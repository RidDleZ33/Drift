/* DRIFT — import contract lint (successor to dev/regions.js, Phase 0-S).
   The single file became a module graph; the two rules that kept the file
   load-order-safe become the two rules that keep the graph load-order-safe:

     1. BAND ORDER — a module imports its own band or a lower one. Bands
        come from the canonical @region tags each file carries (the same
        tags regions.js enforced inside the file). Up-band imports are legal
        ESM only inside DECLARED cycles whose edges are function-body reads
        (ARCH §1.1 exp 3); the cycle set is ratcheted like BACKWARD_BUDGET
        was. Acyclic up-band edges trip the ratchet: hoist the state, or
        amend DECLARED_CYCLES with a sentence in the commit message.
     2. NO FOREIGN TOP-LEVEL ACCESS — at brace depth 0 a module may not
        touch an imported binding: TDZ (the producer may not have evaluated)
        and import bindings are read-only. Inside functions/methods, live
        bindings resolve at call time — legal, and that is what carries the
        old backward edges.
   Plus graph hygiene: every import resolves to a real export, no bare
   specifiers, and no unresolved free names (the symbols a split forgot).

   Cheap regex analysis, same philosophy as regions.js — readable without a
   parser book; regex literals remain a documented blind spot.
   Run: node dev/imports.js                       (exit 1 = fail)          */
const fs = require('fs');
const path = require('path');

const SRC_DIR = path.resolve(__dirname, '../src');
const GREEN = '\x1b[32m', RED = '\x1b[31m', DIM = '\x1b[90m', OFF = '\x1b[0m', BOLD = '\x1b[1m';
let pass = 0, fail = 0;
const ok = (label, detail) => { pass++; console.log('  ' + GREEN + 'PASS' + OFF + ' ' + label + (detail ? '  ' + DIM + detail + OFF : '')); };
const bad = (label, detail) => { fail++; console.log('  ' + RED + 'FAIL' + OFF + ' ' + label + (detail ? '  ' + DIM + detail + OFF : '')); };
const head = t => { console.log('\n' + BOLD + t + OFF); };

const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).sort();

/* ------------------------------------------------------------ strip + depth
   Same tokenizer as regions.js: comments and string/template bodies out,
   brace depth per line. Quotes are PRESERVED so `from './x.js'` survives
   to the import matcher.                                                   */
function analyze(src) {
  const lines = src.split('\n');
  const clean = []; const depthAt = [];
  let depth = 0, inBlock = false, inTpl = false;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    depthAt.push(depth);
    let out = '', q = null;
    for (let j = 0; j < s.length; j++) {
      const c = s[j], n = s[j + 1];
      if (inTpl) { if (c === '\\') { j++; continue; } if (c === '`') { inTpl = false; out += c; } continue; }
      if (inBlock) { if (c === '*' && n === '/') { inBlock = false; j++; } continue; }
      if (q) { out += c; if (c === '\\') { j++; if (s[j]) out += s[j]; continue; } if (c === q) q = null; continue; }
      if (c === '/' && n === '/') break;
      if (c === '/' && n === '*') { inBlock = true; j++; continue; }
      if (c === '`') { inTpl = true; out += c; continue; }
      if (c === '"' || c === "'") { q = c; out += c; continue; }
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') depth--;
      out += c;
    }
    clean.push(out);
  }
  return { lines, clean, depthAt };
}

/* --------------------------------------------------------------- parse one */
function parseModule(file) {
  const src = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
  const a = analyze(src);
  const bands = [];
  const tagRe = /@region\s+(\d+)\s*:\s*([a-z0-9-]+)/;
  a.lines.forEach(l => { const m = tagRe.exec(l); if (m) bands.push({ num: +m[1], id: m[2] }); });

  const imports = [];
  const reImp = /import\s*\{([^}]*)\}\s*from\s*'([^']+)';/g;
  let m;
  while ((m = reImp.exec(src))) {
    imports.push({ from: m[2], names: m[1].split(',').map(s => s.trim()).filter(Boolean),
      line: src.slice(0, m.index).split('\n').length });
  }
  const exports = new Set();
  const reExp = /export\s*\{([^}]*)\}\s*;?/g;
  while ((m = reExp.exec(src))) m[1].split(',').map(s => s.trim()).filter(Boolean).forEach(n => exports.add(n.split(/\s+as\s+/).pop().trim()));

  const localDecl = new Map();
  const params = new Set();
  const KW = /(?:^|[^\w$.])(if|for|while|switch|catch|return|typeof|await|new|in|of|do|else|delete|void|yield)\s*$/;
  const reParams = /\(([^)]{0,400})\)\s*(?:\{|=>)/g;
  const reArrow = /(?:^|[^\w$.\d)])([A-Za-z_$][\w$]*)\s*=>/g;
  const reFor = /\bfor\s*\(\s*(?:const|let|var)\s+(?:\[|\{)?\s*([A-Za-z_$][\w$]*)/g;
  const reCatch = /\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g;
  const pushParams = s => s.split(',').forEach(p => {
    p = p.trim().split(/[=\s{:\]]/)[0];
    if (/^[A-Za-z_$][\w$]*$/.test(p)) params.add(p);
  });
  a.clean.forEach((line, i) => {
    let mm;
    reParams.lastIndex = 0;
    while ((mm = reParams.exec(line))) {
      if (KW.test(line.slice(0, mm.index))) continue;
      pushParams(mm[1]);
    }
    reArrow.lastIndex = 0; while ((mm = reArrow.exec(line))) params.add(mm[1]);
    reFor.lastIndex = 0; while ((mm = reFor.exec(line))) params.add(mm[1]);
    reCatch.lastIndex = 0; while ((mm = reCatch.exec(line))) params.add(mm[1]);
    /* for..of / for..in bindings */
    const reForIn = /\bfor\s*\(\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s+(?:of|in)\b/g;
    reForIn.lastIndex = 0; while ((mm = reForIn.exec(line))) params.add(mm[1]);
    const reDecl = /\b(const|let|class|function)\s+([A-Za-z_$][\w$]*)/g;
    while ((mm = reDecl.exec(line))) if (!localDecl.has(mm[2])) localDecl.set(mm[2], { line: i + 1, kind: mm[1] });
    /* `const { a, b } = …` / `const [ a, b ] = …` */
    const reDestruct = /(?:const|let)\s*[\{[]([^\}\]]*)[\}\]]/g;
    while ((mm = reDestruct.exec(line))) pushParams(mm[1].replace(/:.*?(?=,|$)/g, ''));
  });
  return { file, src, a, bands, imports, exports, localDecl, params };
}

const mods = new Map(FILES.map(f => [f, parseModule(f)]));
const bandOf = m => (m.bands.length ? Math.min(...m.bands.map(b => b.num)) : -1);

const GLOBALS = new Set(('globalThis window document location performance navigator matchMedia innerWidth ' +
  'innerHeight devicePixelRatio requestAnimationFrame cancelAnimationFrame addEventListener removeEventListener ' +
  'AudioContext webkitAudioContext setTimeout clearTimeout setInterval localStorage fetch Math JSON Object Array ' +
  'Set Map Promise Date Number String Boolean RegExp Symbol Error Proxy parseInt parseFloat isNaN isFinite ' +
  'console undefined null true false NaN Infinity this super arguments structuredClone queueMicrotask').split(/\s+/));
const KEYWORDS = new Set(('strict break case catch class const continue debugger default delete do else enum ' +
  'export extends finally for function if import in instanceof let new return super switch this throw try ' +
  'typeof var void while with yield async await of static get set from as').split(/\s+/));

/* =============================================================== 1. layout */
head('1. module graph layout');
const EXPECTED = ['05-camera.js', 'audio.js', 'bodies.js', 'cfg.js', 'gen.js', 'gravity.js', 'instruments.js', 'main.js', 'rails.js', 'solver.js', 'state.js', 'step.js', 'sysformat.js', 'view.js', 'warp.js', 'world.js'];
EXPECTED.join() === FILES.join()
  ? ok(FILES.length + ' modules on disk, named per ARCH §5 (+ 05 camera, + 44 instruments, + Phase 3: 24 rails / 26 warp / 32 gen / 34 sysformat)', FILES.join(' '))
  : bad('unexpected file set', 'found: ' + FILES.join(' '));
const tags = [...mods.values()].map(m => m.file.replace('.js', '') + ':' + (m.bands.map(b => String(b.num).padStart(2, '0')).join('+') || '??'));
const untagged = [...mods.values()].filter(m => !m.bands.length);
untagged.length ? bad('module(s) without @region tags', untagged.map(m => m.file).join(' ')) : ok('every module carries its band tag(s)', tags.join(' · '));

/* ============================================================ 2. band order */
head('2. import direction (band DAG)');
const edges = [];
for (const m of mods.values()) {
  for (const imp of m.imports) {
    const target = path.basename(imp.from);
    if (!imp.from.startsWith('./')) { bad(m.file + ': non-relative import "' + imp.from + '"', 'no bare specifiers — no deps, ever'); continue; }
    if (!mods.has(target)) { bad(m.file + ': imports missing module ' + imp.from); continue; }
    edges.push({ from: m.file, to: target, band: bandOf(m), bandTo: bandOf(mods.get(target)), names: imp.names.length });
  }
}
/* RATCHET, successor to regions.js BACKWARD_BUDGET. The 12 backward symbols
   survive the split as DECLARED up-band imports — each one a function-body
   read that resolves at call time (ARCH §1.1 exp 3). Rule 3 proves that
   property mechanically (zero brace-depth-0 access), so this list is pure
   architecture: which layers may know about which. Lower it by hoisting;
   raise it only with a sentence in the commit message.                     */
const DECLARED_UPBANDED = new Set([
  'solver.js->state.js',   // fracture/onImpact read game.score/shake/flash + killShip — function bodies
  'solver.js->audio.js',   // onImpact/fracture call sfx.impact/boom — function bodies
  'state.js->audio.js',    // input/lifecycle call sfx.unlock/spin/thrust — function bodies (the `sfx` bulk of the 12-symbol backward budget)
  'step.js->audio.js',     // step() calls sfx.thrust/shoot — function body
  'solver.js->world.js',   // fracture() spawns children into world.rocks — function body (one of the 12 measured backward symbols from ARCH §2)
]);
const up = edges.filter(e => e.bandTo > e.band);
const undeclared = up.filter(e => !DECLARED_UPBANDED.has(e.from + '->' + e.to));
undeclared.length ? bad(undeclared.length + ' undeclared up-band import(s)',
  undeclared.map(e => e.from + '(' + e.band + ') \u2192 ' + e.to + '(' + e.bandTo + ')').join(', ') + ' \u2014 hoist the state, or amend DECLARED_UPBANDED with a reason') :
  ok('up-band edges = declared: ' + (up.length ? up.map(e => e.from.replace('.js', '') + '\u2192' + e.to.replace('.js', '')).join(' ') : '(none)'),
    DECLARED_UPBANDED.size + ' declared, each a call-time read proven by \u00a73');
const stale = [...DECLARED_UPBANDED].filter(k => !up.some(e => e.from + '->' + e.to === k));
stale.length ? ok('ratchet carries ' + stale.length + ' edge(s) no longer present', stale.join(' ') + ' \u2014 shrink the set when convenient') :
  ok('ratchet exactly matches the graph', 'no stale allowances');
edges.filter(e => e.from === e.to).length ? bad('self-import') : ok('no self-imports');
mods.get('cfg.js').imports.length === 0 ? ok('cfg.js imports nothing (band 0 root)', 'the DAG has a source') : bad('cfg.js must import nothing');
/* 0b: the camera is band 05 — cfg is the ONLY module below it, so by the
   band rule it can import nothing else; assert it explicitly so a future
   gravity/rails module can never sneak a dependency into the view.    */
const cam = mods.get('05-camera.js');
const camBad = cam ? cam.imports.filter(i => path.basename(i.from) !== 'cfg.js') : ['missing'];
const camTag = cam && cam.bands.some(b => b.num === 5);
(!camTag && camBad.length === 1 && camBad[0] === 'missing') ? bad('05-camera.js missing') :
  camTag && !camBad.length ? ok('05-camera.js: band 05, imports only cfg.js', 'render-path transform; sim bands 10–60 must never import it') :
    bad('05-camera.js must import ONLY cfg.js', cam ? 'found: ' + cam.imports.map(i => i.from).join(' ') : '');
/* 1: gravity is band 22 — a force pass called from step() (band 60) only.
   Its ONLY import is cfg (band 0); it takes the body list as an argument
   so no band-20 or band-30 edge is needed (measured: solver reads the
   open-chart flag off the bodies, testPair needs no gravity import).
   main.js may re-export it — the entry module is exempt from the DAG.   */
const grav = mods.get('gravity.js');
if (!grav) bad('gravity.js missing');
else {
  const gImpOk = grav.imports.every(i => path.basename(i.from) === 'cfg.js');
  const gTag = grav.bands.some(b => b.num === 22);
  const importers = [...mods.values()].filter(m => m.file !== 'main.js' && m.imports.some(i => i.from.endsWith('gravity.js'))).map(m => m.file);
  gTag && gImpOk ? ok('gravity.js: band 22, imports only cfg.js', 'force pass; body list arrives as an argument') :
    bad('gravity.js must carry band 22 and import only cfg.js', 'tags: ' + grav.bands.map(b => b.num).join(',') + ' imports: ' + grav.imports.map(i => i.from).join(' '));
  /* Phase 2 widened the allowed reader set with a reason: step.js calls
     the PASS (applyGravity — still the only mutation site, called once
     per step); instruments.js reads the KERNEL (gravityConfig +
     localField) so the accelerometer subtracts exactly the field the
     sim applies. Phase 3 adds two, each with the same honesty argument:
     rails.js reads the KERNEL (localField — predictArc integrates the
     forward arc with exactly the field the sim applies, DESIGN §6.1's
     requirement, never a re-roll), and view.js reads only gravityConfig
     (the G constant) to feed predictArc — a config read, not the pass.
     A fifth reader needs a sentence like this one.                     */
  const gReaders = new Set(['step.js', 'instruments.js', 'rails.js', 'view.js']);
  importers.length === 4 && importers.every(f => gReaders.has(f)) ? ok('gravity readers = step (pass) + instruments/rails (kernel) + view (config G)', 'declared Phase 3: arcs and readouts must use the shipped field, not a re-roll') :
    bad('gravity.js imported by ' + (importers.join(' ') || 'nobody') + ' — only step.js (pass) + instruments.js (kernel read) may import it');
}
/* 2: instruments is band 44 — derived readouts. It imports cfg + gravity
   ONLY (physics in, numbers out; the field it subtracts must be the
   shipped pass, or the equivalence-principle readout is a re-roll), and
   its ONLY importer is view.js (main.js re-exports for the harness —
   entry module exempt). ARCH §4 rule 3 at module granularity: render
   reads instruments; instruments reads physics; nothing writes physics. */
const instr = mods.get('instruments.js');
if (!instr) bad('instruments.js missing');
else {
  const iImpOk = instr.imports.every(i => ['cfg.js', 'gravity.js'].includes(path.basename(i.from)));
  const iTag = instr.bands.some(b => b.num === 44);
  const iImporters = [...mods.values()].filter(m => m.file !== 'main.js' && m.imports.some(i => i.from.endsWith('instruments.js'))).map(m => m.file);
  iTag && iImpOk ? ok('instruments.js: band 44, imports only cfg + gravity', 'derived readouts; no state, no DOM, no world') :
    bad('instruments.js must carry band 44 and import only cfg/gravity', 'tags: ' + instr.bands.map(b => b.num).join(',') + ' imports: ' + instr.imports.map(i => i.from).join(' '));
  iImporters.length === 1 && iImporters[0] === 'view.js' ? ok('instruments is imported by view.js alone (besides main.js re-export)', 'the draw band paints its strings; the sim never calls it') :
    bad('instruments.js imported by ' + (iImporters.join(' ') || 'nobody') + ' — only view.js may render its readouts');
}
const importMain = [...mods.values()].filter(m => m.file !== 'main.js' && m.imports.some(i => i.from.endsWith('main.js')));
importMain.length ? bad('something imports main.js — boot must stay the entry point', importMain.map(m => m.file).join(' ')) :
  ok('main.js is the leaf entry point', 'owns boot + window.__drift; nothing imports it');

/* ================================================ 3. foreign top-level access */
head('3. no top-level reads/writes across module lines');
const hazards = [];
/* main.js is exempt BY PROOF, not by taste: §2 shows nothing imports it, so
   it is the entry module — ESM fully evaluates every dependency before the
   entry's body begins, which is exactly what boot code is allowed to assume.
   The rule protects library modules from each other's load order.          */
for (const m of mods.values()) {
  if (m.file === 'main.js') continue;
  const imported = new Set();
  for (const imp of m.imports) for (const n of imp.names) imported.add(String(n).split(/\s+as\s+/).pop().trim());
  if (!imported.size) continue;
  for (let i = 0; i < m.a.clean.length; i++) {
    const line = m.a.clean[i];
    if (!line || m.a.depthAt[i] !== 0) continue;
    if (/^\s*(import|export)\b/.test(line)) continue;
    for (const name of imported) {
      const re = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])');
      if (re.test(line)) hazards.push(m.file + ':' + (i + 1) + ' ' + name);
    }
  }
}
hazards.length ? bad(hazards.length + ' foreign name(s) touched at brace depth 0', hazards.slice(0, 8).join(' | ') + ' — TDZ / read-only-binding hazard') :
  ok('every library module touches foreign bindings only inside function bodies', 'main.js exempt as proven entry point; live bindings at call time (ARCH §1.1 exp 3)');

/* ===================================================== 4. export/import match */
head('4. every import resolves to a real export');
const dangling = [];
for (const m of mods.values()) {
  for (const imp of m.imports) {
    const target = mods.get(path.basename(imp.from));
    if (!target) continue;
    for (const n of imp.names) {
      const name = String(n).split(/\s+as\s+/)[0].trim();
      if (!target.exports.has(name)) dangling.push(m.file + ' → ' + name + ' from ' + imp.from);
    }
  }
}
dangling.length ? bad(dangling.length + ' dangling import(s)', dangling.slice(0, 8).join(' | ')) :
  ok('all ' + edges.reduce((s, e) => s + e.names, 0) + ' imported names exist as named exports', edges.length + ' edges');

/* ========================================================= 5. free-name audit */
head('5. no unresolved free names (missed imports)');
/* Anything referenced at brace depth 0 must resolve to a local declaration,
   a recorded param/binding, an import, or a platform global. Block-scope
   locals (depth > 0) are invisible to this analysis — they are exempt. */
const unresolved = new Map();
for (const m of mods.values()) {
  const known = new Set([...GLOBALS, ...KEYWORDS, ...m.params]);
  for (const k of m.localDecl.keys()) known.add(k);
  for (const imp of m.imports) for (const n of imp.names) known.add(String(n).split(/\s+as\s+/).pop().trim());
  const seen = new Set();
  m.a.clean.forEach((line, i) => {
    if (!line || m.a.depthAt[i] !== 0) return;
    if (/^\s*(import|export|@region)/.test(line)) return;
    const scan = line
      .replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""')
      .replace(/([A-Za-z_$][\w$]*)\s*:/g, ' :');  // object keys/ternary middles: reference checked elsewhere or dotted
    const idRe = /(?<![\w$.])([A-Za-z_$][\w$]*)/g;
    let mm;
    while ((mm = idRe.exec(scan))) {
      const name = mm[1];
      if (known.has(name) || seen.has(name)) continue;
      seen.add(name);
      if (!unresolved.has(name)) unresolved.set(name, []);
      unresolved.get(name).push(m.file + ':' + (i + 1));
    }
  });
}
const realUnres = [...unresolved.entries()];
realUnres.length ? bad(realUnres.length + ' unresolved name(s): ' + realUnres.map(([n]) => n).join(', '),
  realUnres.slice(0, 8).map(([n, w]) => n + ' @ ' + w.slice(0, 3).join(',')).join(' | ')) :
  ok('no free variables at module scope — every name resolves to a local, an import, or a platform global');

/* ==================================================== 6. harness surface check */
head('6. harness contract (ARCH §6)');
const main = mods.get('main.js');
const need = ['CFG', 'W', 'game', 'world', 'step', 'Rock', 'Ship', 'Bullet', 'fracture', 'resetWorld', 'startRun', 'toTitle',
  'contacts', 'contactCount', 'testPair', 'solveContact', 'onImpact', 'frame', 'render', '__drift', 'reseed', 'SEED_PIN',
  'particles', 'sparks', 'rings', 'sfx', 'stars', 'Body', 'keys', 'TOUCH', 'broadphase', 'drawHUD', 'resize', 'PAL', 'spawnField',
  'projectPositions', 'noteImpact',
  /* 0b: camera state is harness-visible — the browser suite asserts SYSTEM
     input moves it and ARENA pins it (the band-05 contract).           */
  'camera', 'updateCameraInput',
  /* 1: the gravity pass + the primary are part of the contract: the
     physics suite measures conservation through these exports.        */
  'Star', 'gravityConfig', 'applyGravity', 'potentialEnergy', 'angularMomentum', 'circSpeed', 'softLen', 'includeBody',
  /* 2: the band-22 field sampler + the band-44 readouts are part of the
     contract — the suites measure the shipped derived quantities.      */
  'localField', 'properAccel', 'localG', 'orbitState', 'tidal', 'roundDv', 'readouts',
  /* Phase 3: generator, gate, rails, and the warp/cull policy are part of
     the contract — §16 measures the shipped chart machinery directly.  */
  'generateSystem', 'validateSystem', 'checkSids', 'MATERIALS', 'hohmann',
  'predictArc', 'placeTurn', 'keplerSolve', 'period', 'hillMut', 'hillSphere', 'gladmanDelta',
  'warpAllowed', 'warpFactor', 'chartCull', 'elements', 'loadSystem'];
const missing = need.filter(n => !main.exports.has(n));
missing.length ? bad('main.js does not export harness names: ' + missing.join(' ')) :
  ok('main.js exports the full harness surface (' + need.length + ' names)', 'stub.js reads internals from exports, no bare-name epilogue');
main.src.includes('window.__drift') ? ok('window.__drift assigned by main.js only') : bad('window.__drift not set in main.js');
[...mods.values()].filter(m => m.file !== 'main.js' && /__drift\s*=/.test(m.src)).length ?
  bad('__drift written outside main.js') : ok('__drift assigned nowhere else');

/* ==================================================== 7. delivery shape */
head('7. delivery shape');
const root = path.resolve(__dirname, '..');
const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
/<script type="module" src="src\/main\.js">/.test(idx) ? ok('index.html loads src/main.js as <script type="module">') : bad('index.html does not load src/main.js as type=module');
const bareDeps = [...mods.values()].flatMap(m => m.imports).map(i => i.from).filter(f => !f.startsWith('./'));
bareDeps.length ? bad('bare specifier(s) — the no-deps promise', bareDeps.join(' ')) :
  ok('zero bare specifiers, zero deps in src — no build, no bundler', 'ES modules are the delivery format (ARCH §1.2)');
const totalLines = [...mods.values()].reduce((s, m) => s + m.a.lines.length, 0);
const gameJs = path.join(root, 'game.js');
/* Budget ratchet, raised 2400 → 2800 at Phase 2 and 2800 → 4000 at
   Phase 3 (deviations recorded in STATUS): MAX_LINES was the SPLIT TRIGGER
   for game.js (ARCH §5), and the split happened at 0-S — the number now
   only bounds module-graph growth. Phase 3 lands four new bands (gen,
   sysformat, rails, warp ≈ 990 lines) plus the chart overlay; 3735 today,
   the 265-line headroom is the same discipline as before. Shrink it back
   if the graph ever gets leaner.                                        */
totalLines <= 4000 ? ok('module total ' + totalLines + ' lines ≤ 4000', 'split-trigger budget raised 2400→2800 (Phase 2) →4000 (Phase 3, four new bands; deviation, STATUS)' +
  (fs.existsSync(gameJs) ? ' · game.js (' + fs.readFileSync(gameJs, 'utf8').split('\n').length + ' lines) still on disk until the closing commit deletes it' : ' · game.js retired')) :
  bad('module total ' + totalLines + ' over the 4000 budget');

/* ===================================================== 8. determinism intact */
head('8. seeded stream untouched');
const cfg = mods.get('cfg.js');
cfg.src.includes('mulberry32') && cfg.src.includes('SEED_PIN') ? ok('PRNG + seed pin live in cfg.js (band 00), verbatim from 0a') : bad('PRNG moved or altered');
const escapees = [...mods.values()].map(m => ({
  file: m.file,
  hits: (m.src.replace(/\/\*[\s\S]*?\*\//g, '').match(/Math\.random/g) || []).length,
})).filter(h => h.hits && ['cfg.js', 'audio.js'].indexOf(h.file) < 0);
escapees.length ? bad('Math.random escaped into sim state', escapees.map(h => h.file + ':' + h.hits).join(', ')) :
  ok('Math.random only at the two declared sites', 'cfg seed draw + audio dither buffer (0a deviation) — still true');

console.log('\n' + BOLD + (fail ? RED + fail + ' failed' : GREEN + pass + ' passed') + OFF +
  '  ' + DIM + edges.length + ' import edges · ' + FILES.length + ' modules · bands ' +
  [...mods.values()].map(bandOf).sort((x, y) => x - y).join(',') + OFF + '\n');
process.exit(fail ? 1 : 0);
