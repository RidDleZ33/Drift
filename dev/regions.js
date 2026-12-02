/* DRIFT — region contract lint.
   game.js is one file on purpose (see docs/DRIFT-ARCHITECTURE.md: `file://`
   forbids ES modules, and dev/stub.js evals the whole file). That buys
   zero-build/zero-server, and the price is load-order discipline: top-level
   `const`/`let`/`class` are not hoisted, so a region may not read state
   declared in a later region at top level.

   This enforces the price. Run: node dev/regions.js            (exit 1 = fail)

   Checks
     1. every region carries a canonical `@region NN:id` tag, and tags are in
        ascending order — code pasted into the wrong band trips this
     2. TDZ audit: a top-level (brace-depth 0) read of a `const`/`let`/`class`
        that is declared on a LATER line is a load-order bug
     3. cross-region coupling matrix, and a declared ceiling per consumer
     4. file-size budget, so the split trigger in the doc is never a judgement
        call
*/
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '../game.js');
const MAX_LINES = 2400;                    // split trigger — see DRIFT-ARCHITECTURE.md §5
/* Coupling ratchet. What actually blocks a physical split is a BACKWARD edge:
   a region that reads a symbol declared in a LATER region. Inside one file
   that works (functions run after load), but it becomes a circular import the
   moment the file is cut. So the number that matters is the backward-symbol
   count, and it is ratcheted against an honest measured baseline rather than
   a guessed ideal. Lower it when you cut an edge; never raise it casually.   */
const BACKWARD_BUDGET = 12;      // set from measurement, see the run output
/* Forward edges (consumer after producer) are free at runtime but still cost
   effort to untangle per file when the split happens. Per-consumer ceiling on
   foreign symbols, recorded from measurement, keeps growth visible.          */
const SYMBOL_CEILING = 42;

const GREEN = '\x1b[32m', RED = '\x1b[31m', DIM = '\x1b[90m', OFF = '\x1b[0m', BOLD = '\x1b[1m';
let pass = 0, fail = 0;
function ok(label, detail) {
  pass++; console.log('  ' + GREEN + 'PASS' + OFF + ' ' + label + (detail ? '  ' + DIM + detail + OFF : ''));
}
function bad(label, detail) {
  fail++; console.log('  ' + RED + 'FAIL' + OFF + ' ' + label + (detail ? '  ' + DIM + detail + OFF : ''));
}
function head(t) { console.log('\n' + BOLD + t + OFF); }

/* ------------------------------------------------------------------ tokenize
   Strip comments and string/template bodies, and record brace depth per line.
   Deliberately small: this file must stay readable by someone who has not read
   a parser book. Regex-literals are the one blind spot; they cannot open braces
   that matter here (no top-level declaration lives inside one), so the blind
   spot is documented rather than engineered away.                            */
function analyze(src) {
  const lines = src.split('\n');
  const clean = [];                       // comment/string-stripped line per line
  const depthAt = [];                     // brace depth at the START of each line
  let depth = 0, inBlock = false, inTpl = false;

  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    depthAt.push(inTpl ? depth : depth);
    let out = '', q = null;
    for (let j = 0; j < s.length; j++) {
      const c = s[j], n = s[j + 1];
      if (inTpl) {
        if (c === '\\') { j++; continue; }
        if (c === '`') inTpl = false;
        continue;
      }
      if (inBlock) {
        if (c === '*' && n === '/') { inBlock = false; j++; }
        continue;
      }
      if (q) {
        if (c === '\\') { j++; continue; }
        if (c === q) q = null;
        continue;
      }
      if (c === '/' && n === '/') break;
      if (c === '/' && n === '*') { inBlock = true; j++; continue; }
      if (c === '`') { inTpl = true; continue; }
      if (c === '"' || c === "'") { q = c; continue; }
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') depth--;
      out += c;
    }
    clean.push(out);
  }
  return { lines, clean, depthAt };
}

/* every declaration in the file, in source order. Kept as a list (not deduped)
   because a nested binding that shadows a module name is exactly the case the
   module-state filter needs to see.                                          */
function declarations(a) {
  const decls = [];
  const re = /\b(const|let|class|function)\s+([A-Za-z_$][\w$]*)/g;
  for (let i = 0; i < a.clean.length; i++) {
    const line = a.clean[i];
    if (!line) continue;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(line))) {
      const [, kind, name] = m;
      const col = m.index;
      /* depth at the declaration = file depth at line start, plus the braces
         opened earlier on this same line. Approximating with the line-start
         depth is exact for our house style (declarations start a line).     */
      const depth = a.depthAt[i] + countNet(line.slice(0, col), '{');
      /* Prefer the top-level declaration of a name over a local of the same
         name seen earlier in the file — only module-level state is shared.  */
      decls.push({ name, line: i + 1, kind, depth, col });
      /* `const a = 1, b = 2;` — catch the rest of the list on the same line. */
      if (kind === 'const' || kind === 'let') {
        const rest = line.slice(m.index + m[0].length);
        let m2; const re2 = /,\s*([A-Za-z_$][\w$]*)\s*(?:=|,|$|;|\))/g;
        while ((m2 = re2.exec(rest))) decls.push({ name: m2[1], line: i + 1, kind, depth, col });
      }
    }
  }
  return decls;
}
function countNet(s, ch) {
  const other = ch === '{' ? '}' : '{';
  let n = 0;
  for (const c of s) { if (c === ch) n++; else if (c === other) n--; }
  return n;
}

/* Names bound inside a function body or taken as a parameter. A use of such a
   name is scope-bound, not region-bound: no file boundary would ever see it,
   so counting it fabricates coupling (`x`, `dt`, `v` are not architecture).
   Only names whose ONE binding is at brace depth 0 are module state.          */
function paramNames(a) {
  const set = new Set();
  const push = s => s.split(',').forEach(p => {
    p = p.trim().split(/[=\s{:\]]/)[0];
    if (/^[A-Za-z_$][\w$]*$/.test(p)) set.add(p);
  });
  /* A paren group is a PARAMETER list only when what follows it is `{` or `=>`.
     A call statement ends in `;`, so `showBanner(game.sandbox ? … );` is not
     params. And the token before `(` must not be a control keyword, because
     `if (game.state === 'X') {` would otherwise make `game` a local.         */
  const KW = /(?:^|[^\w$.])(if|for|while|switch|catch|return|typeof|await|new|in|of|do|else|delete|void|yield)\s*$/;
  const reParenParams = /\(([^)]{0,400})\)\s*(?:\{|=>)/g;
  const reBareArrow = /(?:^|[^\w$.\d)])([A-Za-z_$][\w$]*)\s*=>/g;
  const reFor = /\bfor\s*\(\s*(?:const|let|var)\s+(?:\[|\{)?\s*([A-Za-z_$][\w$]*)/g;
  for (const line of a.clean) {
    if (!line) continue;
    let m;
    reParenParams.lastIndex = 0;
    while ((m = reParenParams.exec(line))) {
      if (KW.test(line.slice(0, m.index))) continue;      // condition, not params
      push(m[1]);
    }
    reBareArrow.lastIndex = 0; while ((m = reBareArrow.exec(line))) set.add(m[1]);
    reFor.lastIndex = 0; while ((m = reFor.exec(line))) set.add(m[1]);
  }
  return set;
}

/* regions: canonical tag lines */
function regions(a) {
  const re = /@region\s+(\d+)\s*:\s*([a-z0-9-]+)/;
  const list = [];
  for (let i = 0; i < a.lines.length; i++) {
    const m = re.exec(a.lines[i]);
    if (m) list.push({ num: +m[1], id: m[2], line: i + 1 });
  }
  return list;
}
function regionOf(lineNo, rs) {
  let cur = { num: -1, id: '(none)', line: 0 };
  for (const r of rs) if (r.line <= lineNo) cur = r; else break;
  return cur;
}

/* ---------------------------------------------------------------------- run */
const src = fs.readFileSync(SRC, 'utf8');
const a = analyze(src);
const rs = regions(a);
const allDecls = declarations(a);
const params = paramNames(a);
/* A name is module state iff every binding is at brace depth 0 and it is never
   shadowed as a parameter. Otherwise a "use" may be scope-bound, and counting
   it as region coupling is noise.                                            */
const rebound = new Set();
for (const d of allDecls) if (d.depth > 0) rebound.add(d.name);
for (const p of params) rebound.add(p);
const decls = new Map();
for (const d of allDecls) {
  if (d.depth !== 0 || rebound.has(d.name)) continue;
  if (!decls.has(d.name)) decls.set(d.name, d);
}
const lines = a.lines.length;

console.log('\n' + BOLD + ' DRIFT \u2014 region contract' + OFF + '   ' + DIM +
  path.relative(path.resolve(__dirname, '..'), SRC) + ' \u00b7 ' + lines + ' lines \u00b7 ' +
  rs.length + ' regions' + OFF);

head('1. region tags');
if (rs.length >= 15) ok(rs.length + ' regions tagged', 'expected \u2265 15');
else bad(rs.length + ' regions tagged', 'expected \u2265 15 \u2014 a band lost its tag');
const unsorted = rs.filter((r, i) => i && r.num <= rs[i - 1].num);
if (!unsorted.length) ok('tags strictly ascending', 'file order == declared order');
else bad('tags out of order', unsorted.map(r => r.id + '@' + r.line).join(', ') +
  ' \u2014 code pasted into the wrong band');
const dupNums = rs.filter((r, i) => rs.some((o, j) => j < i && o.num === r.num));
if (!dupNums.length) ok('no duplicate region numbers');
else bad('duplicate region numbers', dupNums.map(r => r.id).join(', '));

head('2. top-level load order (TDZ)');
/* A `const`/`let`/`class` read at brace depth 0 on a line BEFORE its
   declaration line throws at load. Function declarations hoist, so they are
   exempt; so is a declaration's own initialiser referencing itself.          */
const hazards = [];
for (const [name, d] of decls) {
  if (d.kind === 'function') continue;
  if (d.depth !== 0) continue;              // nested declarations are scoped, not global
  const useRe = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])');
  for (let i = 0; i < d.line - 1; i++) {
    const line = a.clean[i];
    if (!line || !useRe.test(line)) continue;
    /* skip a same-line declaration pattern and comment-only lines (already
       stripped), and any use that itself sits at depth > 0                    */
    if (a.depthAt[i] !== 0) continue;
    /* Deferred-execution bodies (one-line functions, arrow closures) run
       after load, so a later declaration inside them is not a TDZ hazard.  */
    if (/=>|\bfunction\b/.test(line)) continue;
    const r = regionOf(i + 1, rs);
    const dr = regionOf(d.line, rs);
    hazards.push({ name, useLine: i + 1, useRegion: r.id, declLine: d.line, declRegion: dr.id, kind: d.kind });
    break;
  }
}
if (!hazards.length) ok('no top-level read precedes its declaration',
  decls.size + ' module-level symbols scanned (' + allDecls.length + ' declarations total)');
else bad(hazards.length + ' load-order hazard(s)',
  hazards.slice(0, 6).map(h => h.name + ' read ' + h.useRegion + ':' + h.useLine +
    ' before ' + h.declRegion + ':' + h.declLine).join(' | '));

/* cross-region coupling matrix (informational; every reference, any depth)   */
head('3. cross-region coupling');
const edges = new Map();                    // consumer -> Map(producer -> count)
const symbols = new Map();                  // consumer -> Set(symbol)
const backward = new Map();                 // consumer -> Set(symbol) read from a LATER region
for (let i = 0; i < a.clean.length; i++) {
  const line = a.clean[i];
  if (!line) continue;
  const cons = regionOf(i + 1, rs);
  for (const [name, d] of decls) {
    if (!new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])').test(line)) continue;
    const prod = regionOf(d.line, rs);
    if (prod.num === cons.num || cons.num < 0) continue;
    if (!edges.has(cons.id)) edges.set(cons.id, new Map());
    const m = edges.get(cons.id);
    m.set(prod.id, (m.get(prod.id) || 0) + 1);
    if (!symbols.has(cons.id)) symbols.set(cons.id, new Set());
    symbols.get(cons.id).add(name);
    /* Backward = this use sits above the producer's declaration line. Inside
       one file it survives (functions execute post-load); as two files it is
       a circular import. This count is the true cost of a physical split.   */
    if (i + 1 < d.line) {
      if (!backward.has(cons.id)) backward.set(cons.id, new Set());
      backward.get(cons.id).add(name);
    }
  }
}
const rows = [...edges].map(([id, m]) => ({
  id,
  out: [...m].sort((x, y) => y[1] - x[1]),
  total: [...m.values()].reduce((s, v) => s + v, 0),
  syms: symbols.get(id).size,
  back: backward.has(id) ? [...backward.get(id)] : [],
})).sort((x, y) => y.back.length - x.back.length || y.syms - x.syms);
let totalEdges = 0;
console.log('  ' + DIM + 'region            foreign  \u2190 producers                split-cost (reads state declared below it)' + OFF);
for (const r of rows) {
  totalEdges += r.out.reduce((s, [, v]) => s + v, 0);
  const over = r.syms > SYMBOL_CEILING;
  console.log('  ' + (over ? RED : ' ') + r.id.padEnd(17) + DIM +
    String(r.syms).padStart(5) + '  ' + r.out.map(([p, v]) => p + ':' + v).join(' ').padEnd(48) +
    (r.back.length ? RED + ' \u2191 ' + r.back.length + ': ' + r.back.slice(0, 5).join(' ') +
      (r.back.length > 5 ? ' +' + (r.back.length - 5) : '') + OFF : GREEN + ' \u2014 cuttable clean' + OFF));
}
const totalBack = new Set(rows.flatMap(r => r.back)).size;
const backHot = rows.filter(r => r.back.length);
if (totalBack <= BACKWARD_BUDGET) {
  ok('backward-symbol budget: ' + totalBack + ' \u2264 ' + BACKWARD_BUDGET,
    backHot.length + ' region(s) read state declared below them \u2014 these are the edges a split must cut first');
} else {
  bad('backward-symbol budget blown: ' + totalBack + ' > ' + BACKWARD_BUDGET,
    'a split now forces circular imports; cut edges before adding files');
}
const hot = rows.filter(r => r.syms > SYMBOL_CEILING);
if (!hot.length) ok('every region reads \u2264 ' + SYMBOL_CEILING + ' foreign symbols',
  'worst: ' + (rows[0] ? rows[0].id + ' ' + rows[0].syms : 'n/a'));
else bad('regions over the foreign-symbol ceiling', hot.map(r => r.id + ' ' + r.syms).join(', ') +
  ' \u2014 raise SYMBOL_CEILING deliberately, or cut the edge');

head('4. split budget');
if (lines <= MAX_LINES) ok(lines + ' lines \u2264 ' + MAX_LINES, 'split trigger not reached');
else bad(lines + ' lines > ' + MAX_LINES, 'the physical split is now overdue \u2014 act on doc \u00a75');

console.log('\n' + BOLD + (fail ? RED + fail + ' failed' : GREEN + pass + ' passed') + OFF +
  '  ' + DIM + totalEdges + ' cross-region reference edges \u00b7 ' + totalBack +
  ' distinct backward symbols \u00b7 ' + decls.size + ' declarations' + OFF + '\n');
process.exit(fail ? 1 : 0);
