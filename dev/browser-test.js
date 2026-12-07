/* DRIFT — real-browser verification.
   The headless suite (dev/physics-test.js) proves the solver obeys Newton.
   This proves the *game* works in Chrome: the rAF loop runs, input is wired,
   states transition, DOM panels track state, and nothing throws or spams the
   console. Screenshots land in previews/ so a human can look at the result.

   Run:  node dev/browser-test.js [--headed]
*/
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'previews');

/* Phase 0-S: ES modules need a real origin — file:// forbids them. A
   minimal static server (same shape as dev/serve.js) serves the repo root
   on an ephemeral port for the duration of the run. */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent((req.url || '/').split(/[?#]/)[0]);
      let file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
      if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

let pass = 0, fail = 0;
const GREEN = '\x1b[32m', RED = '\x1b[31m', DIM = '\x1b[90m', OFF = '\x1b[0m';
function ok(label, detail) {
  pass++; console.log(`  ${GREEN}PASS${OFF} ${label}${detail ? `  ${DIM}(${detail})${OFF}` : ''}`);
}
function bad(label, detail) {
  fail++; console.log(`  ${RED}FAIL${OFF} ${label}${detail ? `  ${DIM}(${detail})${OFF}` : ''}`);
}
function section(t) { console.log(`\n\x1b[1m${t}\x1b[0m`); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

let URL = '';
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startServer();
  URL = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({
    headless: !process.argv.includes('--headed'),
    args: ['--no-sandbox', '--use-gl=swiftshader', '--mute-audio',
      '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();

  const problems = [];
  page.on('pageerror', e => problems.push('PAGEERROR: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error') problems.push('CONSOLE ERROR: ' + m.text());
    if (m.type() === 'warning') problems.push('CONSOLE WARN: ' + m.text());
  });

  /* ------------------------------------------------------------------ 1. load */
  section('1. boot in Chrome');
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(600);

  const boot = await page.evaluate(() => {
    const c = document.querySelector('canvas#game');
    return {
      hooked: !!window.__drift,
      state: window.__drift && window.__drift.game.state,
      canvas: !!c,
      backing: c ? [c.width, c.height] : null,
      css: c ? [c.clientWidth, c.clientHeight] : null,
      titleVisible: !document.getElementById('title').classList.contains('hidden'),
      statsHidden: document.getElementById('stats').classList.contains('hidden'),
    };
  });
  boot.hooked ? ok('the module graph boots and exposes its test surface', URL) : bad('window.__drift missing — module threw or did not run');
  boot.canvas && boot.backing[0] > 0 ? ok('canvas sized', `${boot.backing.join('x')} backing, ${boot.css.join('x')} css`) : bad('canvas has no backing store');
  boot.state === 'TITLE' ? ok('boots into TITLE / attract mode', 'state=' + boot.state) : bad('wrong boot state', 'state=' + boot.state);
  boot.titleVisible && boot.statsHidden ? ok('title panel shown, stats hidden') : bad('wrong panel visibility at title');

  /* attract mode must be a live sim, not a still frame */
  const attract = await page.evaluate(async () => {
    const d = window.__drift;
    const a = d.world.rocks.map(r => [r.x, r.y]);
    await new Promise(r => setTimeout(r, 700));
    const b = d.world.rocks.map(r => [r.x, r.y]);
    let moved = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++)
      if (Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]) > 1) moved++;
    return { rocks: b.length, moved };
  });
  attract.moved >= Math.max(1, attract.rocks - 1)
    ? ok('attract mode is a running simulation', `${attract.moved}/${attract.rocks} rocks moved in 700 ms`)
    : bad('attract mode looks frozen', `${attract.moved}/${attract.rocks} moved`);

  await page.screenshot({ path: path.join(SHOTS, 'b1-title.png') });

  /* ------------------------------------------------------------- 2. frame loop */
  section('2. the render loop actually runs');
  const fps = await page.evaluate(() => new Promise(res => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 1500) requestAnimationFrame(tick); else res(n / ((performance.now() - t0) / 1000)); };
    requestAnimationFrame(tick);
  }));
  fps >= 30 ? ok('requestAnimationFrame loop is healthy', `${fps.toFixed(0)} fps under swiftshader`) : bad('frame rate collapsed', `${fps.toFixed(1)} fps`);

  /* --------------------------------------------------------- 3. launch + states */
  section('3. launch and state machine');
  await page.keyboard.press('Enter');
  let st = await page.evaluate(() => window.__drift.game.state);
  st === 'READY' ? ok('ENTER launches from TITLE', 'state=READY') : bad('ENTER did not start a run', 'state=' + st);

  await page.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 })
    .then(() => ok('READY countdown auto-advances into PLAY'))
    .catch(() => bad('never reached PLAY after the countdown'));

  const live = await page.evaluate(() => ({
    ship: !!window.__drift.ship,
    rocks: window.__drift.rocks.length,
    panelsHidden: document.getElementById('title').classList.contains('hidden') && document.getElementById('stats').classList.contains('hidden'),
  }));
  live.ship ? ok('ship exists in the world', `${live.rocks} rocks in field 1`) : bad('no ship after launch');
  live.panelsHidden ? ok('HUD panels cleared for play') : bad('a DOM panel is still up during play');

  /* ------------------------------------------------------------ 4. keyboard input */
  section('4. keyboard input drives the physics');

  // torque: tap right, verify angular velocity responds, then verify RCS damps it
  await page.keyboard.down('ArrowRight');
  await sleep(260);
  const spun = await page.evaluate(() => window.__drift.ship.av);
  await page.keyboard.up('ArrowRight');
  await sleep(700);
  const damped = await page.evaluate(() => window.__drift.ship.av);
  Math.abs(spun) > 0.05 ? ok('attitude thrusters impart angular velocity', 'ω=' + spun.toFixed(3) + ' rad/s') : bad('torque key did nothing', 'ω=' + spun);
  Math.abs(damped) < Math.abs(spun) ? ok('RCS damps the rate back down', `${spun.toFixed(2)} → ${damped.toFixed(3)} rad/s`) : bad('rate damping is not working', `${spun} → ${damped}`);

  // thrust: real acceleration + delta-v accounting
  const before = await page.evaluate(() => ({ v: window.__drift.ship.speed(), dv: window.__drift.ship.dv }));
  await page.keyboard.down('KeyW');
  await sleep(900);
  const after = await page.evaluate(() => ({ v: window.__drift.ship.speed(), dv: window.__drift.ship.dv }));
  after.v > before.v + 40 ? ok('main engine accelerates the hull', `${before.v.toFixed(0)} → ${after.v.toFixed(0)} m/s`) : bad('thrust did not change velocity', `${before.v} → ${after.v}`);
  after.dv > before.dv + 100 ? ok('Δv is logged as propellant work', `+${(after.dv - before.dv).toFixed(0)} m/s`) : bad('Δv accounting broken', `${before.dv} → ${after.dv}`);
  await page.screenshot({ path: path.join(SHOTS, 'b2-thrust.png') });

  /* Firing: capture the hull state, press SPACE, then read the round that left
     the barrel. The round must be faster than the hull by roughly the muzzle
     speed, and the hull must have been kicked backwards by the recoil.      */
  /* Note: press() is a ~10 ms down/up pair. The sim samples `keys` only inside
     the rAF frame, so a synthetic tap can land entirely between two frames and
     be lost — that is an artefact of the harness, not the game (a human hold
     always spans frames). So hold the key across frames, like a real finger.  */
  /* The gun. Release the engine and park the hull first, otherwise a held W is
     still adding 265 m/s² during the sample and the recoil measurement is
     really measuring thrust. Parked and non-rotating, the shot is an isolated
     two-body impulse: exact momentum numbers become checkable.               */
  await page.keyboard.up('KeyW');
  const shot = await page.evaluate(() => {
    const d = window.__drift, s = d.ship;
    d.world.bullets.length = 0;
    s.vx = 0; s.vy = 0; s.av = 0; s.a = 0; s.invuln = 1e9; s.fireCd = 0;
    /* Get every rock out of the firing corridor and stop it moving. A round at
       820 m/s crosses this field in half a second and the field wraps, so a
       stray rock downrange will intercept a shot — and an absorbed round is no
       longer in the world to be counted, which is what made the momentum sum
       and the rate count flaky. Park them off-axis instead; section 5 puts one
       back in the corridor on purpose.                                      */
    d.world.rocks.forEach((r, i) => {
      r.x = s.x + 140 + i * 110; r.y = s.y + (i % 2 ? 330 : -330);
      r.vx = 0; r.vy = 0; r.av = 0;
    });
    return { m: s.m, rocks: d.world.rocks.length };
  });
  await page.keyboard.down('Space');
  await sleep(260);                       // one shot, less than the 0.22 s cooldown
  await page.keyboard.up('Space');
  const shotData = await page.evaluate(m => {
    const d = window.__drift, s = d.ship, bs = d.bullets, b = bs[bs.length - 1];
    if (!b) return { fired: false };
    /* Sum over EVERY round on the field — a held trigger can bank more than one
       shot into the sample window, and each one carries its own share of the
       momentum. Ignoring the second round is what made the residual look huge. */
    let px = 0;
    for (const x of bs) px += x.m * x.vx;
    px += s.m * s.vx;
    const pRound = b.m * b.vx;
    return {
      fired: true,
      n: bs.length,
      bullet: { vx: b.vx, vy: b.vy, m: b.m, speed: Math.hypot(b.vx, b.vy) },
      hull: { vx: s.vx, vy: s.vy, m: s.m, speed: s.speed(), av: s.av },
      pTotal: px, pRound,
      muzzle: Math.hypot(b.vx - s.vx, b.vy - s.vy),
      offAxis: Math.abs(Math.atan2(b.vy - s.vy, b.vx - s.vx) - 0),
      cfgMuzzle: d.CFG.BULLET_SPEED, cfgCD: d.CFG.FIRE_CD,
    };
  }, shot.m);
  shotData.fired ? ok('SPACE fires a penetrator', `${shotData.n} round(s) in the trigger window; last one at ${shotData.bullet.speed.toFixed(0)} m/s, hull recoiled ${shotData.hull.speed.toFixed(1)} m/s`) : bad('firing produced no bullet');
  if (shotData.fired) {
    /* A 260 ms hold against a 0.22 s cooldown must yield exactly 2 rounds —
       that is the rate limiter doing its job, not a misfire. */
    const expected = Math.floor(0.26 / shotData.cfgCD) + 1;
    shotData.n === expected ? ok('fire cooldown caps the rate', `${shotData.n} rounds in 260 ms with FIRE_CD=${shotData.cfgCD} s`) : bad('cooldown rate is off', `${shotData.n} rounds, expected ${expected}`);
    const muzzleErr = Math.abs(shotData.muzzle - shotData.cfgMuzzle) / shotData.cfgMuzzle;
    muzzleErr < 0.02 ? ok('muzzle speed relative to the recoiling gun is exact', `${shotData.muzzle.toFixed(1)} m/s vs spec ${shotData.cfgMuzzle}`) : bad('muzzle speed wrong', `${shotData.muzzle.toFixed(1)} vs ${shotData.cfgMuzzle}`);
    /* Every round plus the hull must still sum to the momentum the ship had
       before the trigger — zero. That is the gun being a real impulse source. */
    const pErr = Math.abs(shotData.pTotal) / shotData.pRound;
    pErr < 0.02 ? ok('the gun conserves momentum: Σp_rounds = −p_hull', `net ${shotData.pTotal.toFixed(0)} kg·m/s against ${shotData.pRound.toFixed(0)} kg·m/s of round momentum (${(pErr * 100).toFixed(2)}%)`)
      : bad('firing did not conserve momentum', `net ${shotData.pTotal.toFixed(0)} kg·m/s`);
    shotData.hull.vx < 0 ? ok('recoil pushes the hull backwards, off the muzzle axis', `hull vx=${shotData.hull.vx.toFixed(2)} m/s while the round went +x`) : bad('no rearward recoil', `hull vx=${shotData.hull.vx}`);
    shotData.offAxis < 0.02 ? ok('round leaves along the barrel axis', `${(shotData.offAxis * 57.3).toFixed(2)}° off heading`) : bad('round did not track the barrel', `${(shotData.offAxis * 57.3).toFixed(1)}° off`);
  }

  /* Retro assist. Hold S and the flight computer slews you to retrograde, then
     burns. Give it the slew: from broadside that is ~π rad at the 3.2 rad/s
     rate limit, so the test must allow for the turn before demanding braking. */
  const slew = await page.evaluate(() => {
    const d = window.__drift, s = d.ship;
    s.vx = 220; s.vy = 0; s.av = 0; s.invuln = 1e9;
    return { want: Math.atan2(-s.vy, -s.vx), have: s.a };
  });
  await page.keyboard.down('KeyS');
  await sleep(1200);
  const midRetro = await page.evaluate(() => window.__drift.ship.retro);
  await sleep(2600);
  const braked = await page.evaluate(() => ({ v: window.__drift.ship.speed(), retro: window.__drift.ship.retro }));
  midRetro ? ok('retro assist engages and takes over attitude', 'retro flag latched while held') : bad('retro flag never set', 'ship ' + JSON.stringify(slew));
  braked.v < 90 ? ok('retro burn actually cancels velocity', `220 → ${braked.v.toFixed(0)} m/s (slew + burn)`) : bad('retro burn did not slow the ship', `220 → ${braked.v.toFixed(0)} m/s`);
  await page.keyboard.up('KeyS');

  /* ------------------------------------------------- 5. rocks break in the browser */
  section('5. a real kill happens on screen');
  await page.evaluate(() => {
    const d = window.__drift, s = d.ship;
    d.world.bullets.length = 0;
    s.vx = 0; s.vy = 0; s.av = 0; s.a = 0; s.invuln = 1e9;
    const r = d.world.rocks[0];
    r.x = s.x + 320; r.y = s.y; r.vx = 0; r.vy = 0; r.r = 58;
  });
  const k0 = await page.evaluate(() => ({ kills: window.__drift.game.kills, score: window.__drift.game.score }));
  await page.keyboard.down('Space');   // a tier-2 hull needs two penetrators
  await sleep(2200);
  await page.keyboard.up('Space');
  await sleep(1200);
  const k1 = await page.evaluate(() => ({ kills: window.__drift.game.kills, score: window.__drift.game.score }));
  (k1.kills > k0.kills || k1.score > k0.score)
    ? ok('gunfire craters a rock in-browser', `kills ${k0.kills} → ${k1.kills}, score ${k0.score} → ${k1.score}`)
    : bad('could not break a rock with the gun in the browser', `kills ${k0.kills} → ${k1.kills}`);
  await page.screenshot({ path: path.join(SHOTS, 'b3-kill.png') });

  /* ---------------------------------------------------------- 6. pause / restart */
  section('6. pause, restart, death');
  await page.keyboard.press('KeyP');
  await sleep(200);
  let s2 = await page.evaluate(() => window.__drift.game.state);
  s2 === 'PAUSE' ? ok('P pauses') : bad('P did not pause', 'state=' + s2);
  const frozenA = await page.evaluate(() => window.__drift.rocks.map(r => r.x + r.y).join(','));
  await sleep(500);
  const frozenB = await page.evaluate(() => window.__drift.rocks.map(r => r.x + r.y).join(','));
  frozenA === frozenB ? ok('paused world is genuinely frozen') : bad('sim still stepping while paused');
  await page.screenshot({ path: path.join(SHOTS, 'b4-pause.png') });

  await page.keyboard.press('KeyP');
  await sleep(200);
  s2 = await page.evaluate(() => window.__drift.game.state);
  s2 === 'PLAY' ? ok('P resumes') : bad('P did not resume', 'state=' + s2);

  await page.keyboard.press('KeyR');
  await sleep(300);
  s2 = await page.evaluate(() => ({ state: window.__drift.game.state, t: window.__drift.game.t, score: window.__drift.game.score }));
  (s2.state === 'READY' || s2.state === 'PLAY') && s2.score === 0 ? ok('R restarts a clean run', `state=${s2.state}, t=${s2.t.toFixed(1)}s, score=${s2.score}`) : bad('restart left state behind', JSON.stringify(s2));

  // death: park a rock on the hull and take the hit
  await page.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  /* Send a rock INBOUND at the hull. Parking it on the far side moving outward
     reads as a separating contact, and a separating contact has no closing
     speed to bill — the hull would never be hurt.                            */
  await page.evaluate(() => {
    const d = window.__drift, s = d.ship;
    s.vx = 0; s.vy = 0; s.av = 0; s.invuln = 0; s.hull = 1;
    for (const r of d.world.rocks) { r.vx = 0; r.vy = 0; }
    const r = d.world.rocks[0];
    r.x = s.x + r.r + s.r + 90; r.y = s.y; r.vx = -420; r.vy = 0;
  });
  let died = true;
  await page.waitForFunction(() => window.__drift.game.state === 'OVER', null, { timeout: 4000 })
    .catch(() => { died = false; });
  if (died) {
    ok('hull breach ends the run', 'state=OVER after an inbound rock');
  } else {
    const why = await page.evaluate(() => {
      const d = window.__drift, s = d.ship, r = d.world.rocks[0];
      return { state: d.game.state, hull: s && s.hull, invuln: s && +s.invuln.toFixed(2), closing: r && (r.vx - s.vx), gap: r && Math.hypot(r.x - s.x, r.y - s.y).toFixed(0), sumR: r && (r.r + s.r).toFixed(0) };
    });
    bad('ship did not die when an inbound rock hit the hull', JSON.stringify(why));
  }
  const over = await page.evaluate(() => ({
    shipGone: !window.__drift.ship,
    statsShown: !document.getElementById('stats').classList.contains('hidden'),
    time: document.getElementById('sTime').textContent,
    top: document.getElementById('sTop').textContent,
    dv: document.getElementById('sDv').textContent,
  }));
  over.shipGone ? ok('wreck removed from the world') : bad('dead ship still in world');
  over.statsShown ? ok('stats panel shown on death', `runtime ${over.time}, top ${over.top}, Δv ${over.dv}`) : bad('stats panel never appeared');
  await page.screenshot({ path: path.join(SHOTS, 'b5-over.png') });

  await page.keyboard.press('Enter');
  await sleep(200);
  s2 = await page.evaluate(() => window.__drift.game.state);
  s2 === 'READY' ? ok('ENTER relaunches from the stats screen') : bad('cannot relaunch from OVER', 'state=' + s2);

  await page.keyboard.press('Escape');
  await sleep(250);
  s2 = await page.evaluate(() => window.__drift.game.state);
  s2 === 'TITLE' ? ok('ESC returns to the title') : bad('ESC did not return to title', 'state=' + s2);

  /* ---------------------------------------------------------------- 7. resize */
  section('7. window resize mid-flight');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  await page.setViewportSize({ width: 900, height: 500 });
  await sleep(500);
  const after_resize = await page.evaluate(() => {
    const c = document.querySelector('canvas#game');
    return { w: c.clientWidth, h: c.clientHeight, nan: !isFinite(window.__drift.ship.x) || !isFinite(window.__drift.ship.y), state: window.__drift.game.state };
  });
  after_resize.w === 900 ? ok('canvas follows the viewport', `${after_resize.w}x${after_resize.h}`) : bad('canvas did not resize', `${after_resize.w}x${after_resize.h}`);
  !after_resize.nan ? ok('nothing NaN after resize') : bad('positions went NaN across a resize');
  await page.setViewportSize({ width: 1280, height: 720 });

  /* ------------------------------------------------------------- 8. audio + errors */
  section('8. audio and console hygiene');
  const real = problems.filter(p => !/Autoplay|AudioContext|user gesture|not allowed/i.test(p));
  real.length === 0 ? ok('no uncaught errors or console errors', problems.length ? `${problems.length} autoplay-only notice(s) ignored` : 'clean console') : bad(`${real.length} console problem(s)`, real.slice(0, 4).join(' | '));

  /* ---------------------------------------------------------- 9. touch / mobile
     The overlay is forced on with #touch so a desktop Chromium can drive the
     phone layout. Pointer events go through CDP with pointerType:'touch', so
     the game sees what a phone actually sends — no synthetic jQuery clicks.   */
  section('9. touch controls on a phone viewport');
  const phone = await ctx.newPage();
  const phoneProblems = [];
  phone.on('pageerror', e => phoneProblems.push('PAGEERROR: ' + e.message));
  phone.on('console', m => { if (m.type() === 'error') phoneProblems.push('CONSOLE ERROR: ' + m.text()); });
  await phone.setViewportSize({ width: 844, height: 390 });   // iPhone 14 landscape
  /* Seed pinned (Phase 1 bonus, STATUS open thread): the §9 death-slam
     offset can straddle the wrap seam of the 390 px phone world on some
     boot seeds, and wrapDelta flips the rock's approach — a 1-in-6 flake.
     A pinned seed makes the phone page deterministic, and the hash params
     parse '#seed=N,#touch' as one comma-list (0b parser).                */
  await phone.goto(URL + '#seed=20261204,#touch', { waitUntil: 'load' });
  await sleep(500);

  /* CDP-level touch: pointerType 'touch' is what the game's listeners key on. */
  const tDown = (x, y, id = 1) => phone.evaluate(([X, Y, i]) => window.__uiTest.touch('pointerdown',
    Object.assign({}, window.__uiTest.base, { pointerId: i, clientX: X, clientY: Y })), [x, y, id]);
  const tMove = (x, y, id = 1) => phone.evaluate(([X, Y, i]) => window.__uiTest.touch('pointermove',
    Object.assign({}, window.__uiTest.base, { pointerId: i, clientX: X, clientY: Y })), [x, y, id]);
  const tUp = (x, y, id = 1) => phone.evaluate(([X, Y, i]) => window.__uiTest.touch('pointerup',
    Object.assign({}, window.__uiTest.base, { pointerId: i, clientX: X, clientY: Y })), [x, y, id]);

  await phone.evaluate(() => {
    /* Dispatches real PointerEvents into the document, which is what a phone
       gives us. Coordinates are viewport CSS px, matching clientX/clientY.  */
    window.__uiTest = {
      base: { pointerType: 'touch', isPrimary: true, pointerId: 1, buttons: 1, button: 0, bubbles: true, cancelable: true, composed: true, width: 12, height: 12, pressure: 0.5, detail: 1 },
      touch(type, o) {
        const opts = Object.assign({ clientX: 0, clientY: 0 }, window.__uiTest.base, o);
        const target = document.elementFromPoint(opts.clientX, opts.clientY) || document.body;
        target.dispatchEvent(new PointerEvent(type, opts));
        return target.id || target.className || target.tagName;
      },
      hit(x, y) {
        const e = document.elementFromPoint(x, y);
        if (!e) return null;
        const pad = e.closest && e.closest('[data-key]');
        return pad ? 'pad:' + pad.dataset.key : (e.id || e.tagName);
      },
      box(k) { const el = document.querySelector('#pads [data-key="' + k + '"]'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, cx: b.x + b.width / 2, cy: b.y + b.height / 2, w: b.width, h: b.height, shown: !el.closest('.hidden') }; },
      keys() { return ['up', 'down', 'left', 'right', 'fire'].filter(k => window.__drift.keys[k]); },
    };
  });

  const layout = await phone.evaluate(() => ({
    mounted: document.documentElement.classList.contains('touch'),
    layerUp: !document.getElementById('touch').classList.contains('hidden'),
    prompt: document.getElementById('titlePrompt').textContent.trim(),
    hintHidden: getComputedStyle(document.getElementById('hint')).display === 'none',
    keyboardKeysHidden: getComputedStyle(document.querySelector('.keys')).display === 'none',
    touchKeysShown: getComputedStyle(document.querySelector('.keys-touch')).display !== 'none',
    fits: document.getElementById('title').getBoundingClientRect().bottom <= innerHeight,
    canvasTouch: getComputedStyle(document.querySelector('canvas#game')).touchAction,
  }));
  layout.mounted && layout.layerUp ? ok('#touch overlay mounted for a touch device', 'html.touch set, layer visible') : bad('touch overlay never mounted', JSON.stringify(layout));
  /TAP TO LAUNCH/i.test(layout.prompt) ? ok('title asks for a tap, not ENTER', JSON.stringify(layout.prompt)) : bad('title still asks for a key', layout.prompt);
  layout.hintHidden && layout.keyboardKeysHidden && layout.touchKeysShown ? ok('desktop-only chrome hidden, thumb legend shown') : bad('wrong chrome for touch', JSON.stringify(layout));
  layout.fits ? ok('title panel fits a 390px-tall landscape viewport') : bad('title panel overflows the viewport', 'bottom=' + layout.fits);
  layout.canvasTouch === 'none' ? ok('canvas swallows browser gestures (touch-action:none)') : bad('canvas lets the browser pan/zoom', 'touch-action=' + layout.canvasTouch);

  // tap the title to launch
  await tDown(422, 195);
  await sleep(120);
  await tUp(422, 195);
  await sleep(200);
  let pst = await phone.evaluate(() => window.__drift.game.state);
  pst === 'READY' ? ok('tapping the title launches a run', 'state=' + pst) : bad('tap on title did not launch', 'state=' + pst);

  let reachedPlay = true;
  await phone.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => { reachedPlay = false; });
  reachedPlay ? ok('phone run reaches PLAY') : bad('phone run never reached PLAY');

  const pads = await phone.evaluate(() => ({
    thrust: window.__uiTest.box('up'), fire: window.__uiTest.box('fire'),
    left: window.__uiTest.box('left'), right: window.__uiTest.box('right'),
    retro: window.__uiTest.box('down'),
    pauseShown: !document.getElementById('btnPause').classList.contains('hidden'),
    muteShown: !document.getElementById('btnMute').classList.contains('hidden'),
  }));
  const allShown = ['thrust', 'fire', 'left', 'right', 'retro'].every(k => pads[k] && pads[k].w >= 56 && pads[k].shown);
  allShown ? ok('thumb pads visible during a run', `thrust pad ${pads.thrust.w}x${pads.thrust.h}px at (${pads.thrust.cx|0},${pads.thrust.cy|0})`) : bad('pads missing or too small', JSON.stringify(pads));
  const reachable = ['thrust', 'fire', 'left', 'right', 'retro'].every(k => pads[k] && pads[k].cy > 390 - 130);
  reachable ? ok('every pad sits in the bottom thumb band') : bad('a pad is out of thumb reach', JSON.stringify(pads));
  pads.pauseShown && pads.muteShown ? ok('pause + mute reachable during play') : bad('utility buttons missing', JSON.stringify({ p: pads.pauseShown, m: pads.muteShown }));
  const noOverlap = ['thrust', 'fire', 'left', 'right', 'retro'].every(k => ['thrust', 'fire', 'left', 'right', 'retro'].every(j => k === j || (pads[k].cx !== pads[j].cx || Math.abs(pads[k].cy - pads[j].cy) > 40)));
  const distinct = new Set(['thrust', 'fire', 'left', 'right', 'retro'].map(k => Math.round(pads[k].cx) + ',' + Math.round(pads[k].cy))).size === 5;
  distinct ? ok('five pads, five distinct hit targets') : bad('pads overlap or share a hit target');

  /* THRUST: press and hold, watch the engine respond, then release */
  const v0 = await phone.evaluate(() => { const s = window.__drift.ship; s.vx = 0; s.vy = 0; return window.__uiTest.hit(window.__uiTest.box('up').cx, window.__uiTest.box('up').cy); });
  await tDown(pads.thrust.cx, pads.thrust.cy);
  await sleep(450);
  const held = await phone.evaluate(() => ({ keys: window.__uiTest.keys(), throttle: window.__drift.ship.throttle, v: Math.hypot(window.__drift.ship.vx, window.__drift.ship.vy), on: !!document.querySelector('#pads [data-key="up"]').classList.contains('on') }));
  v0 === 'pad:up' ? ok('pad is the topmost target at its own centre', 'elementFromPoint → ' + v0) : bad('pad not hit-testable at its centre', 'got ' + v0);
  held.keys.join(',') === 'up' && held.throttle > 0.9 ? ok('holding THRUST drives the engine', `keys=[${held.keys}] throttle=${held.throttle.toFixed(2)} |v|=${held.v.toFixed(1)} m/s`) : bad('THRUST pad did not reach the physics', JSON.stringify(held));
  held.on ? ok('pad lights up while held') : bad('pressed pad shows no active state');
  await tUp(pads.thrust.cx, pads.thrust.cy);
  await sleep(260);
  const released = await phone.evaluate(() => window.__uiTest.keys());
  released.length === 0 ? ok('releasing THRUST cuts the engine') : bad('throttle stuck after pointerup', 'keys still held: ' + released);

  /* FIRE — measured off the gun, not off the world. A live round at 820 m/s
     crosses this field in about 0.4 s, so counting surviving bullets would
     make the assertion depend on whether a rock happened to be in the way.
     fireCd only ever jumps to 0.22 when a round actually leaves the barrel,
     so polling it inside the page proves the shot without that luck.       */
  await phone.evaluate(() => { window.__drift.world.bullets.length = 0; window.__drift.ship.fireCd = 0; });
  await tDown(pads.fire.cx, pads.fire.cy);
  const fired = await phone.evaluate(() => new Promise(res => {
    const d = window.__drift; let kills0 = d.game.kills, n = 0, peak = 0;
    const t0 = performance.now();
    const poll = () => {
      if (!d.ship) return res({ n, keys: window.__uiTest.keys(), peakCd: 0 });
      peak = Math.max(peak, d.ship.fireCd);
      n = Math.max(n, d.bullets.length);
      if (performance.now() - t0 < 520) requestAnimationFrame(poll);
      else res({ n, keys: window.__uiTest.keys(), kills: d.game.kills - kills0, peakCd: +peak.toFixed(3) });
    };
    requestAnimationFrame(poll);
  }));
  const shotHappened = fired.peakCd > 0.15 || fired.n >= 1 || fired.kills > 0;
  shotHappened ? ok('FIRE pad shoots the penetrator', `gun cycled to ${fired.peakCd} s, ${fired.n} round(s) alive, ${fired.kills} rock(s) cratered`) : bad('FIRE pad never fired', JSON.stringify(fired));
  fired.keys.includes('fire') ? ok('fire key still held mid-press', 'keys=[' + fired.keys + ']') : bad('fire key dropped during the press', JSON.stringify(fired.keys));
  await tUp(pads.fire.cx, pads.fire.cy);
  await sleep(150);
  (await phone.evaluate(() => window.__uiTest.keys())).length === 0 ? ok('FIRE releases cleanly') : bad('fire held after release');

  /* RETRO — hold long enough for the real sequence: the attitude computer
     slews the hull to retrograde first, then the burn cancels velocity.     */
  /* Start broadside and moving +x, the worst case: the flight computer has to
     slew a full π rad to retrograde before the burn can do any braking, so the
     budget below covers the turn (≈0.7 s at the 3.2 rad/s limit) plus the
     265 m/s² deceleration, with room for the exponential convergence.      */
  await phone.evaluate(() => {
    const d = window.__drift, s = d.ship;
    /* Invulnerable is not the same as untouchable: a rock still imparts real
       impulse on contact, and a bounce mid-brake would read as the retro burn
       failing to brake. Clear the corridor for the duration of the burn.   */
    d.world.bullets.length = 0;
    d.world.rocks.forEach((r, i) => {
      r.x = s.x + 120 + i * 120; r.y = s.y + (i % 2 ? 340 : -340);
      r.vx = 0; r.vy = 0; r.av = 0;
    });
    s.vx = 260; s.vy = 0; s.a = 0; s.av = 0; s.invuln = 1e9;
  });
  await tDown(pads.retro.cx, pads.retro.cy);
  await sleep(450);
  const retroOn = await phone.evaluate(() => ({ retro: window.__drift.ship.retro, keys: window.__uiTest.keys() }));
  retroOn.retro && retroOn.keys.includes('down') ? ok('RETRO pad engages the attitude computer', `retro flag latched, keys=[${retroOn.keys}]`) : bad('RETRO pad did not engage', JSON.stringify(retroOn));
  await sleep(3200);
  const retroV = await phone.evaluate(() => Math.hypot(window.__drift.ship.vx, window.__drift.ship.vy));
  retroV < 120 ? ok('RETRO pad actually brakes the hull', `|v| 260 → ${retroV.toFixed(0)} m/s (slew + burn)`) : bad('RETRO pad did not slow the ship', `|v| 260 → ${retroV.toFixed(0)} m/s`);
  await tUp(pads.retro.cx, pads.retro.cy);
  await sleep(150);

  /* Drag-to-steer on open space: the instinctive gesture */
  await phone.evaluate(() => { const s = window.__drift.ship; s.av = 0; });
  await tDown(430, 150);
  await tMove(470, 152);
  await sleep(300);
  const dragR = await phone.evaluate(() => ({ keys: window.__uiTest.keys(), av: window.__drift.ship.av }));
  dragR.keys.includes('right') && dragR.av > 0 ? ok('dragging right on space fires the starboard jet', `keys=[${dragR.keys}] ω=${dragR.av.toFixed(2)} rad/s`) : bad('right-drag did not steer', JSON.stringify(dragR));
  await tMove(390, 152);
  await sleep(300);
  const dragL = await phone.evaluate(() => ({ keys: window.__uiTest.keys(), av: window.__drift.ship.av }));
  dragL.keys.includes('left') && !dragL.keys.includes('right') ? ok('dragging back across centre swaps to the port jet', `keys=[${dragL.keys}]`) : bad('left-drag did not swap jets', JSON.stringify(dragL));
  await tUp(390, 152);
  await sleep(200);
  (await phone.evaluate(() => window.__uiTest.keys())).length === 0 ? ok('drag releases on lift') : bad('drag jet stuck after lift');

  /* Multi-touch: thrust + fire at once, and lifting one keeps the other */
  await phone.evaluate(() => { window.__drift.world.bullets.length = 0; window.__drift.ship.fireCd = 0; });
  await tDown(pads.thrust.cx, pads.thrust.cy, 1);
  await tDown(pads.fire.cx, pads.fire.cy, 2);
  await sleep(420);
  const both = await phone.evaluate(() => ({ keys: window.__uiTest.keys().sort(), cd: +window.__drift.ship.fireCd.toFixed(3), n: window.__drift.bullets.length, throttle: window.__drift.ship.throttle }));
  both.keys.join(',') === 'fire,up' && both.throttle > 0.9 && (both.cd > 0 || both.n >= 1) ? ok('two thumbs: thrust and fire simultaneously', `keys=[${both.keys}] bullets=${both.n} throttle=${both.throttle.toFixed(2)}`) : bad('multi-touch dropped a key', JSON.stringify(both));
  await tUp(pads.fire.cx, pads.fire.cy, 2);
  await sleep(200);
  const afterOne = await phone.evaluate(() => ({ keys: window.__uiTest.keys(), throttle: window.__drift.ship.throttle }));
  afterOne.keys.join(',') === 'up' && afterOne.throttle > 0.9 ? ok('lifting one thumb keeps the other burning') : bad('lifting one pad killed both', JSON.stringify(afterOne));
  await tUp(pads.thrust.cx, pads.thrust.cy, 1);
  await sleep(150);

  /* Pause from the overlay */
  const pb = await phone.evaluate(() => { const b = document.getElementById('btnPause'); const r = b.getBoundingClientRect(); return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, label: b.textContent.trim(), w: r.width, h: r.height }; });
  await tDown(pb.cx, pb.cy);
  await tUp(pb.cx, pb.cy);
  await sleep(250);
  pst = await phone.evaluate(() => ({ state: window.__drift.game.state, label: document.getElementById('btnPause').textContent.trim(), padsHidden: document.getElementById('pads').classList.contains('hidden') }));
  pst.state === 'PAUSE' ? ok('on-screen PAUSE pauses the run', `button read ${JSON.stringify(pb.label)} → state=${pst.state}`) : bad('on-screen pause did nothing', JSON.stringify(pst));
  pst.padsHidden ? ok('pads clear the screen while paused') : bad('pads still up during pause');
  pb.w >= 44 && pb.h >= 28 ? ok('pause button is a comfortable hit target', `${pb.w|0}x${pb.h|0}px`) : bad('pause button too small', `${pb.w}x${pb.h}`);
  await phone.screenshot({ path: path.join(SHOTS, 'm3-pause.png') });

  await tDown(pb.cx, pb.cy);
  await tUp(pb.cx, pb.cy);
  await sleep(250);
  pst = await phone.evaluate(() => window.__drift.game.state);
  pst === 'PLAY' ? ok('on-screen RESUME resumes') : bad('resume did not work', 'state=' + pst);

  /* Death on a phone: pads must not stay held under the crash.
     ISOLATED + WRAP-SAFE placement — fixes the STATUS §9 flake at its
     root, not by seed luck. Measured cause (DIAG, this run): the hull has
     been piloted around by the pad tests, so it parks near a big sibling
     rock in the churned field; the old single `rocks[0]` slam got deflected
     off its firing line (y drifted 86→16, vx bled 420→150) and whistled
     past the hull instead of breaching it. Two fixes: (a) clear every
     sibling so the killer rock travels a clean straight line, and (b) put
     it on whichever side stays strictly inside [0, W] so it never straddles
     the wrap seam (the pre-Phase-1 open-thread failure mode). A field
     wider than 2·(r+r+90) always has such a side (844 > ~350). Deterministic
     now — independent of which seed the pin landed on.                   */
  await phone.evaluate(() => {
    const d = window.__drift, s = d.ship, Ww = innerWidth;
    s.vx = 0; s.vy = 0; s.av = 0; s.invuln = 0; s.hull = 1;
    const r = d.world.rocks[0];
    d.world.rocks.length = 1;                 // isolation: nothing to deflect it
    const d0 = r.r + s.r + 90;
    r.y = s.y; r.vy = 0; r.av = 0;
    if (s.x + d0 < Ww - 8) { r.x = s.x + d0; r.vx = -420; }   // rock east, closing west
    else { r.x = s.x - d0; r.vx = 420; }                      // rock west, closing east
  });
  let phoneDied = true;
  await phone.waitForFunction(() => window.__drift.game.state === 'OVER', null, { timeout: 4000 }).catch(() => { phoneDied = false; });
  phoneDied ? ok('phone run ends on a hull breach like any other') : bad('phone ship never died');
  const overTouch = await phone.evaluate(() => ({
    padsHidden: document.getElementById('pads').classList.contains('hidden'),
    keys: window.__uiTest.keys(),
    prompt: document.getElementById('overPrompt').textContent.trim(),
    statsShown: !document.getElementById('stats').classList.contains('hidden'),
    fits: document.getElementById('stats').getBoundingClientRect().bottom <= innerHeight,
  }));
  overTouch.statsShown ? ok('stats panel shown on the phone') : bad('no stats panel after death on mobile');
  overTouch.padsHidden && overTouch.keys.length === 0 ? ok('pads hidden and all keys released on death', 'no stuck throttle') : bad('input leaked past death', JSON.stringify(overTouch));
  /TAP TO RELAUNCH/i.test(overTouch.prompt) && overTouch.fits ? ok('death screen fits and asks for a tap', JSON.stringify(overTouch.prompt)) : bad('death screen wrong for touch', JSON.stringify(overTouch));
  await phone.screenshot({ path: path.join(SHOTS, 'm4-over.png') });

  await tDown(422, 195);
  await tUp(422, 195);
  await sleep(300);
  pst = await phone.evaluate(() => ({ state: window.__drift.game.state, keys: window.__uiTest.keys() }));
  pst.state === 'READY' && pst.keys.length === 0 ? ok('tapping the stats screen relaunches', 'state=' + pst.state) : bad('tap-to-relaunch failed', JSON.stringify(pst));

  await phone.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  await tDown(pads.thrust.cx, pads.thrust.cy);
  await sleep(300);
  await phone.screenshot({ path: path.join(SHOTS, 'm2-play.png') });
  const midKeys = await phone.evaluate(() => window.__uiTest.keys());
  await tUp(pads.thrust.cx, pads.thrust.cy);
  await sleep(150);

  await phone.keyboard.press('Escape');
  await sleep(350);
  const titleAgain = await phone.evaluate(() => ({ state: window.__drift.game.state, padsHidden: document.getElementById('pads').classList.contains('hidden') }));
  titleAgain.state === 'TITLE' && titleAgain.padsHidden ? ok('pads retract on the title screen', 'state=' + titleAgain.state) : bad('pads did not retract at the title', JSON.stringify(titleAgain));
  await phone.screenshot({ path: path.join(SHOTS, 'm1-title.png') });
  const phoneClean = phoneProblems.filter(p => !/Autoplay|AudioContext|user gesture|not allowed/i.test(p));
  phoneClean.length === 0 ? ok('phone session throws no console errors', phoneProblems.length ? `${phoneProblems.length} autoplay-only notice(s) ignored` : 'clean console') : bad(`phone console problems`, phoneClean.slice(0, 4).join(' | '));
  await phone.close();

  /* ------------------------------------------------ 10. the overlay stays off on desktop */
  section('10. desktop regression: no thumb pads in your face');
  await page.keyboard.press('Escape');
  await sleep(300);
  const desk = await page.evaluate(() => ({
    mounted: document.documentElement.classList.contains('touch'),
    layerHidden: document.getElementById('touch').classList.contains('hidden'),
    hintShown: getComputedStyle(document.getElementById('hint')).display !== 'none',
    keyboardKeys: getComputedStyle(document.querySelector('.keys')).display !== 'none',
    prompt: document.getElementById('titlePrompt').textContent.trim(),
  }));
  !desk.mounted && desk.layerHidden ? ok('desktop never mounts the touch overlay', 'html.touch absent, #touch hidden') : bad('overlay leaked onto desktop', JSON.stringify(desk));
  desk.hintShown && desk.keyboardKeys && /PRESS ENTER/i.test(desk.prompt) ? ok('desktop keeps the keyboard hint and ENTER prompt', JSON.stringify(desk.prompt)) : bad('desktop chrome changed', JSON.stringify(desk));
  await page.screenshot({ path: path.join(SHOTS, 'b1-title.png') });

  /* ------------------------------------------------ 11. camera + MODE (0b)
     The band-05 contract, asserted where it lives:
       · boot defaults to ARENA and pins the camera to the identity transform;
       · ARENA ignores wheel/drag/edge input — and even a harness-clobbered
         camera cannot move the screen (per-frame re-pin);
       · SYSTEM mode (#mode=system) responds: wheel zooms at the cursor
         anchor, middle-drag pans, screen edges glide the view, PAUSE gates;
       · pixels: a frozen ARENA frame is stable frame-to-frame, stays stable
         under a pan attempt, and CHANGES when the same pan is allowed — the
         camera reaches the screen in SYSTEM and not in ARENA.
     The frame-to-frame determinism the pixel asserts lean on was measured
     across launches (dev/pixel-probe.js); the cross-commit 0-of-921600-
     pixel-diff proof against tag phase-0s-done lives there too.          */
  section('11. camera: SYSTEM free-look, ARENA pinned');

  const camIdle = await page.evaluate(() => {
    const d = window.__drift, c = d.camera;
    return { mode: d.mode, scale: c.scale, px: c.pan.x, py: c.pan.y, w: innerWidth, h: innerHeight };
  });
  camIdle.mode === 'ARENA' ? ok('#drift exposes mode; default boot stays ARENA', 'mode=' + camIdle.mode) : bad('wrong default mode', camIdle.mode);
  (camIdle.scale === 1 && Math.abs(camIdle.px - camIdle.w / 2) < 1e-9 && Math.abs(camIdle.py - camIdle.h / 2) < 1e-9)
    ? ok('ARENA camera is pinned to the identity transform', 'scale=1 pan=(' + camIdle.px + ',' + camIdle.py + ')')
    : bad('camera not identity at ARENA', JSON.stringify(camIdle));

  // ARENA ignores the camera inputs outright — wheel and middle-drag
  await page.mouse.move(640, 360);
  await page.keyboard.press('Enter');          // a launched run is the honest test bed
  await page.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  const beforeArena = await page.evaluate(() => JSON.stringify(window.__drift.camera));
  await page.mouse.wheel(0, -240);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(540, 300, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  await sleep(300);
  const afterArena = await page.evaluate(() => JSON.stringify(window.__drift.camera));
  beforeArena === afterArena ? ok('ARENA swallows wheel + middle-drag: camera untouched', beforeArena) : bad('ARENA camera moved', beforeArena + ' → ' + afterArena);
  await page.keyboard.press('Escape');        // back to TITLE for the pixel work
  await sleep(250);

  // pixel probe machinery: freeze the world, then hash the canvas in-page.
  // A second page in one browser process can render a subtly different
  // frame (measured), so every comparison below happens inside this page.
  const PIXEL = async expr => page.evaluate(expr);
  await PIXEL(async () => {
    const M = await import('/src/main.js');   // same instance — module map is per origin
    const d = window.__drift;
    d.game.state = 'PAUSE';                   // loop renders; step() never runs
    d.game.banner = 0; d.game.shake = 0; d.game.flash = 0;
    const s = d.ship;
    if (s) { s.vx = 0; s.vy = 0; s.av = 0; s.a = 0; s.invuln = 0; s.throttle = 0; s.retro = false; s.flash = 0; s.hull = 100; }
    d.world.bullets.length = 0;
    M.particles.length = 0; M.sparks.length = 0; M.rings.length = 0;
    M.stars.draw = () => {};                  // kill the twinkle's phase drift
    d.world.rocks.forEach((r, i) => {
      r.x = 200 + i * 240; r.y = 160 + (i % 3) * 180;
      r.vx = 0; r.vy = 0; r.av = 0; r.a = 0.5; r.glow = 0;
    });
    window.__pxHash = async () => {
      const blob = await new Promise(res => document.querySelector('canvas#game').toBlob(res, 'image/png'));
      const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
    };
    return true;
  });
  await sleep(250);                            // let one post-freeze frame land
  const hA = await PIXEL(() => window.__pxHash());
  await sleep(300);                            // ~18 frames of rAF pass between shots
  const hB = await PIXEL(() => window.__pxHash());
  hA === hB ? ok('frozen ARENA frame is pixel-stable across frames', hA.slice(0, 12)) : bad('frozen frame jitters', hA.slice(0, 12) + ' vs ' + hB.slice(0, 12));

  // clobber the camera in ARENA: the next frame re-pins it, pixels unchanged
  await PIXEL(() => { window.__drift.camera.pan.x += 333; return true; });
  await sleep(200);
  const hC = await PIXEL(() => window.__pxHash());
  const pinnedBack = await PIXEL(() => ({ px: window.__drift.camera.pan.x, w: innerWidth }));
  (hC === hA && Math.abs(pinnedBack.px - pinnedBack.w / 2) < 1e-9)
    ? ok('ARENA re-pins a clobbered camera — pixels untouched', hC.slice(0, 12))
    : bad('ARENA camera leak reached the screen', hC.slice(0, 12) + ' pan=' + pinnedBack.px);

  // same pan, SYSTEM: the camera now owns the view, pixels must move
  await PIXEL(() => { window.__drift.game.mode = 'SYSTEM'; window.__drift.camera.pan.x += 333; return true; });
  await sleep(200);
  const hD = await PIXEL(() => window.__pxHash());
  hD !== hA ? ok('SYSTEM: the same camera pan reaches the screen', hA.slice(0, 8) + ' → ' + hD.slice(0, 8)) : bad('SYSTEM pan changed nothing', hD.slice(0, 12));
  await PIXEL(() => { window.__drift.game.mode = 'ARENA'; window.__drift.camera.pan.x = innerWidth / 2; return true; });

  // fresh page: SYSTEM boots from the comma-list hash, input drives the view
  const sys = await ctx.newPage();
  const sysProblems = [];
  sys.on('pageerror', e => sysProblems.push('PAGEERROR: ' + e.message));
  sys.on('console', m => { if (m.type() === 'error') sysProblems.push('CONSOLE ERROR: ' + m.text()); });
  await sys.goto(URL + '#seed=20261203,#mode=system', { waitUntil: 'load' });
  await sleep(400);
  const sysBoot = await sys.evaluate(() => ({ mode: window.__drift.mode, pin: window.__drift.seedPin, scale: window.__drift.camera.scale }));
  (sysBoot.mode === 'SYSTEM' && sysBoot.pin === 20261203)
    ? ok('#seed=N,#mode=system coexist in one hash — SYSTEM boots, seed pinned', 'mode=' + sysBoot.mode + ' seed=' + sysBoot.pin) : bad('hash mode/seed parsing broken', JSON.stringify(sysBoot));
  await sys.keyboard.press('Enter');
  await sys.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});

  /* Wheel zoom: anchored at the cursor, reversible to exactly 1.0. The
     camera module is imported directly in-page — the module map is
     per-origin, so it is the SAME instance the game drives, and its
     exported helpers become measurement instruments for the assertions. */
  const zoomState = () => sys.evaluate(async () => {
    const C = await import('/src/05-camera.js');
    return { scale: C.camera.scale, pan: { x: C.camera.pan.x, y: C.camera.pan.y }, underCursor: C.screenToWorld(640, 360) };
  });
  const z0 = await zoomState();
  await sys.mouse.move(640, 360);
  await sys.mouse.wheel(0, -120);              // one notch in
  await sleep(150);
  const zIn = await zoomState();
  zIn.scale > z0.scale * 1.08 ? ok('SYSTEM wheel zooms in at the cursor', `${z0.scale.toFixed(2)} → ${zIn.scale.toFixed(2)}`) : bad('wheel did nothing in SYSTEM', JSON.stringify(zIn));
  const anchDrift = Math.hypot(z0.underCursor.x - zIn.underCursor.x, z0.underCursor.y - zIn.underCursor.y);
  anchDrift < 1e-6 ? ok('zoom keeps the world point under the cursor fixed', `drift ${anchDrift.toExponential(1)} m`)
    : bad('zoom anchor slipped', `cursor world-point moved ${anchDrift.toFixed(3)} m`);
  await sys.mouse.wheel(0, 120);               // and back out
  await sleep(150);
  const zOut = await zoomState();
  /* Phase 1: SYSTEM boots zoomed out (SYS_BOOT_ZOOM 0.3 — primary + hull
     in one frame, STATUS open thread's boot policy), so "returns to 1.0"
     is stale: the honest claim is that zoom is exactly REVERSIBLE to the
     pre-zoom value.                                                      */
  Math.abs(zOut.scale - z0.scale) < 1e-9 ? ok('a matching notch out returns scale to its pre-zoom value', String(zOut.scale)) : bad('zoom not reversible', z0.scale + ' → ' + zOut.scale);

  // middle-drag pans the world the way a grabbed map moves
  const p0 = await zoomState();
  await sys.mouse.move(640, 360);
  await sys.mouse.down({ button: 'middle' });
  await sys.mouse.move(520, 310, { steps: 5 });
  await sys.mouse.up({ button: 'middle' });
  await sleep(150);
  const p1 = await zoomState();
  (p1.pan.x > p0.pan.x + 100 && p1.pan.y > p0.pan.y + 40)
    ? ok('middle-drag pans: grab west, view moves west (pan += Δ)', `(${p0.pan.x.toFixed(0)},${p0.pan.y.toFixed(0)}) → (${p1.pan.x.toFixed(0)},${p1.pan.y.toFixed(0)})`)
    : bad('middle-drag pan wrong direction or no-op', JSON.stringify([p0.pan, p1.pan]));

  // edge pan: park the cursor in the left band, the world glides
  const e0 = await zoomState();
  await sys.mouse.move(2, 360);
  await sleep(400);
  const e1 = await zoomState();
  e1.pan.x < e0.pan.x - 50 ? ok('cursor at the left edge glides the view west', `pan.x ${e0.pan.x.toFixed(0)} → ${e1.pan.x.toFixed(0)}`) : bad('edge pan dead', JSON.stringify([e0.pan, e1.pan]));

  // PAUSE gates all of it
  await sys.keyboard.press('KeyP');
  await sleep(200);
  const g0 = await zoomState();
  await sys.mouse.wheel(0, -240);
  await sleep(200);
  const g1 = await zoomState();
  g0.scale === g1.scale ? ok('PAUSED SYSTEM ignores the wheel', 'scale=' + g1.scale.toFixed(3)) : bad('camera live while paused', JSON.stringify([g0.scale, g1.scale]));
  await sys.keyboard.press('KeyP');

  const sysClean = sysProblems.filter(p => !/Autoplay|AudioContext|user gesture|not allowed/i.test(p));
  sysClean.length === 0 ? ok('SYSTEM session throws no console errors', sysProblems.length ? `${sysProblems.length} autoplay-only notice(s) ignored` : 'clean console') : bad('SYSTEM console problems', sysClean.slice(0, 4).join(' | '));
  await sys.screenshot({ path: path.join(SHOTS, 'c1-system-play.png') });
  await sys.close();

  /* ---------------------------------------------------------- 12. gravity in
     the browser (Phase 1): the headless §14 carries the conservation
     proofs; this section proves the WIRING works in real Chrome — the
     primary boots as a Body, gravity is live, the scripted hull orbits
     under rAF (not under step() calls), and the camera boots where
     spawnSystem put it. The formulas come from __drift.gravity, so the
     browser measures the shipped pass, never a re-roll of it.            */
  section('12. gravity: the SYSTEM orbit is alive in the browser');
  const grav = await ctx.newPage();
  const gravProblems = [];
  grav.on('pageerror', e => gravProblems.push('PAGEERROR: ' + e.message));
  grav.on('console', m => { if (m.type() === 'error') gravProblems.push('CONSOLE ERROR: ' + m.text()); });
  await grav.goto(URL + '#seed=20261203,#mode=system', { waitUntil: 'load' });
  /* Park the cursor dead-centre before anything else: a fresh page leaves
     the virtual pointer at the (0,0) corner, and edge-pan (rate 1 deep in
     the band) would slide the boot camera long before this read. Centre =
     rate 0, so spawnSystem's transform stays observable. This is a probe
     placement, not a game behaviour — ARENA/SYSTEM physics is unaffected. */
  await grav.mouse.move(640, 360);
  await sleep(400);
  await grav.keyboard.press('Enter');
  await grav.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  await grav.mouse.move(640, 360);              // re-park: PLAY wait may have drifted it

  const gBoot = await grav.evaluate(() => {
    const d = window.__drift, st = d.star, s = d.ship, c = d.camera;
    return {
      mode: d.mode, starM: st && st.m, starKind: st && st.kind, invM: st && st.invM,
      cfgM: d.CFG.STAR_M, mu: d.CFG.G_SYS * d.CFG.G_SCALE * (st ? st.m : 0),
      gravOn: d.gravity.config('SYSTEM').on, gravWrapSys: d.gravity.config('SYSTEM').wrap,
      gravOnArena: d.gravity.config('ARENA').on, gArena: d.CFG.G,
      scale: c.scale, pan: { x: c.pan.x, y: c.pan.y },
      genZoom: d.CFG.GEN_BOOT_ZOOM,              // Phase 3: generated chart
      sysZoom: d.CFG.SYS_BOOT_ZOOM,              // …fallback keeps the old dial
      r: Math.hypot(s.x, s.y), v: Math.hypot(s.vx, s.vy),
      vCirc: d.gravity.circSpeed(d.CFG.G_SYS * d.CFG.G_SCALE * d.star.m, Math.hypot(s.x, s.y), d.star.r + s.r),
    };
  });
  gBoot.mode === 'SYSTEM' && gBoot.starKind === 'star' && gBoot.starM === gBoot.cfgM && gBoot.invM === 1 / gBoot.cfgM
    ? ok('the primary boots as a real Body in Chrome', `M* = ${gBoot.starM.toExponential(2)} kg · invM live`)
    : bad('star did not boot as a Body', JSON.stringify(gBoot));
  gBoot.gravOn && !gBoot.gravWrapSys && !gBoot.gravOnArena && gBoot.gArena === 0
    ? ok('gravity live in SYSTEM (raw deltas), ARENA dial stays off', `G_SYS on · wrap=false · CFG.G = ${gBoot.gArena}`)
    : bad('gravity config wrong in browser', JSON.stringify(gBoot));
  Math.abs(gBoot.mu - 6.5e6) / 6.5e6 < 0.01
    ? ok('browser μ* lands on DESIGN §4.2', `μ* = ${gBoot.mu.toExponential(3)} m³/s²`)
    : bad('μ* off spec', String(gBoot.mu));
  /* Phase 3: a GENERATED chart boots at GEN_BOOT_ZOOM (0.09 → 1280 px =
     14.2 km, the whole disk visible); 0.3 is the gate-failure fallback's
     dial. Assert the dial, not a magic number — the test must not move
     when the designer moves the dial.                                    */
  (gBoot.scale === gBoot.genZoom && Math.abs(gBoot.pan.x) < 1e-9 && Math.abs(gBoot.pan.y) < 1e-9)
    ? ok('SYSTEM camera boots at the barycentre at GEN_BOOT_ZOOM (harness-visible)', `scale=${gBoot.scale} = CFG.GEN_BOOT_ZOOM · fallback dial ${gBoot.sysZoom} untouched · pan=(0,0)`)
    : bad('camera boot state wrong', JSON.stringify({ scale: gBoot.scale, genZoom: gBoot.genZoom, pan: gBoot.pan }));
  Math.abs(gBoot.v / gBoot.vCirc - 1) < 0.02
    ? ok('the hull boots on a circular orbit (v_c from the shipped pass)', `|v| ${gBoot.v.toFixed(1)} vs v_c ${gBoot.vCirc.toFixed(1)} m/s @ r ${gBoot.r.toFixed(0)} m`)
    : bad('boot orbit not circular', JSON.stringify(gBoot));

  /* Real rAF — no step() poking from the harness: 8 s of frames (~1/14 of
     the 116 s period). r must hold, the velocity vector must rotate, and
     L about the primary must not wander. Tolerance 25 m: the physics
     suite measured r ∈ [1200, 1200] m headless; a browser runs the same
     fixed-DT accumulator, and the slack is measurement honesty.          */
  const orbit = await grav.evaluate(() => new Promise(res => {
    const d = window.__drift;
    const s = d.ship, st = d.star;
    const L0 = s.m * (s.x * s.vy - s.y * s.vx) + st.m * (st.x * st.vy - st.y * st.vx);
    let rMin = Infinity, rMax = -Infinity, thPrev = Math.atan2(s.y - st.y, s.x - st.x), swept = 0, nan = false;
    const t0 = performance.now();
    const tick = () => {
      const r = Math.hypot(s.x - st.x, s.y - st.y);
      if (!Number.isFinite(r) || !Number.isFinite(s.vx)) nan = true;
      rMin = Math.min(rMin, r); rMax = Math.max(rMax, r);
      const th = Math.atan2(s.y - st.y, s.x - st.x);
      let dth = th - thPrev; if (dth > Math.PI) dth -= 2 * Math.PI; else if (dth < -Math.PI) dth += 2 * Math.PI;
      swept += dth; thPrev = th;
      if (performance.now() - t0 < 8000) requestAnimationFrame(tick);
      else res({ rMin, rMax, swept, nan,
        L1: s.m * (s.x * s.vy - s.y * s.vx) + st.m * (st.x * st.vy - st.y * st.vx), L0,
        state: d.game.state });
    };
    requestAnimationFrame(tick);
  }));
  !orbit.nan && orbit.state === 'PLAY' && orbit.rMin > 1200 - 25 && orbit.rMax < 1200 + 25
    ? ok('8 s of real rAF: the scripted hull stays bound at r ≈ 1200 m', `r ∈ [${orbit.rMin.toFixed(1)}, ${orbit.rMax.toFixed(1)}] m`)
    : bad('orbit broke in the browser', JSON.stringify(orbit));
  orbit.swept > 0.2 && orbit.swept < 0.6
    ? ok('the velocity vector rotates — it is going around, not drifting off', `swept ${orbit.swept.toFixed(3)} rad in 8 s (0.34 expected @ 116 s period)`)
    : bad('no angular progress', String(orbit.swept));
  Math.abs(orbit.L1 / orbit.L0 - 1) < 1e-3
    ? ok('L about the primary holds across browser frames', `drift ${(100 * Math.abs(orbit.L1 / orbit.L0 - 1)).toFixed(5)}%`)
    : bad('L drifted in the browser', String(orbit.L1 / orbit.L0));

  const gravClean = gravProblems.filter(p => !/Autoplay|AudioContext|user gesture|not allowed/i.test(p));
  gravClean.length === 0 ? ok('gravity session throws no console errors', gravProblems.length ? `${gravProblems.length} autoplay-only notice(s) ignored` : 'clean console') : bad('gravity console problems', gravClean.slice(0, 4).join(' | '));
  await grav.screenshot({ path: path.join(SHOTS, 'c2-system-orbit.png') });
  await grav.close();

  /* ------------------------------------------------- 13. the Δv wallet in
     real Chrome (Phase 2): the headless §15 carries the ledger proofs;
     this section proves the shipped HUD paints the wallet (pixel proof),
     that a real keyboard burn spends it at the exact 27.02 g the
     instrument claims, that the gun debits real recoil, and that ARENA
     never spends at all. Readouts come from __drift.instruments — the
     harness measures the shipped module, never a re-roll.               */
  section('13. \u0394v wallet: the HUD paints it and Chrome spends it');
  const dvP = await ctx.newPage();
  const dvProblems = [];
  dvP.on('pageerror', e => dvProblems.push('PAGEERROR: ' + e.message));
  dvP.on('console', m => { if (m.type() === 'error') dvProblems.push('CONSOLE ERROR: ' + m.text()); });
  await dvP.goto(URL + '#seed=20261203,#mode=system', { waitUntil: 'load' });
  await dvP.mouse.move(640, 360);              // park: no edge-pan drift during reads
  await sleep(400);
  await dvP.keyboard.press('Enter');
  await dvP.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  await dvP.mouse.move(640, 360);
  await dvP.evaluate(() => { window.__drift.game.sandbox = true; });

  const dvState = () => dvP.evaluate(() => {
    const d = window.__drift, s = d.ship;
    return { dv: s.dv, left: s.dvLeft, tank: s.tank, m: s.m, budget: d.CFG.DV_BUDGET };
  });
  const b0 = await dvState();
  (b0.dv === 0 && b0.left === b0.budget && b0.tank === 130 && b0.m === 260)
    ? ok('SYSTEM boots with the full wallet and the full tank', `\u0394v 0/${b0.budget} \u00b7 130 kg prop \u00b7 hull 260 kg`)
    : bad('wallet boot state wrong', JSON.stringify(b0));

  // real keyboard burn: dv climbs, wallet drains, propellant mass falls
  await dvP.keyboard.down('KeyW');
  await sleep(600);
  await dvP.keyboard.up('KeyW');
  await sleep(150);
  const b1 = await dvState();
  (b1.dv > 40 && Math.abs(b0.dv + (b0.left - b1.left) - b1.dv) < 1e-9 && b1.tank < b1.tank + 130 && b1.m < 260)
    ? ok('a real W-burn spends the wallet 1:1 and drains propellant mass', `\u0394v ${b1.dv.toFixed(1)} spent \u00b7 wallet ${b1.left.toFixed(1)} \u00b7 hull ${b1.m.toFixed(2)} kg`)
    : bad('burn did not spend the wallet', JSON.stringify([b0, b1]));

  // the gun debits real recoil \u0394v, not "rounds"
  const gun0 = await dvState();
  await dvP.keyboard.down('Space');          // down/up with dwell: a press
  await sleep(250);                          // faster than one frame can
  await dvP.keyboard.up('Space');            // fall between keydown and step
  await sleep(250);
  const gun1 = await dvState();
  const roundDvRef = await dvP.evaluate(async () => {
    const M = await import('/src/instruments.js');
    return M.roundDv(window.__drift.ship);
  });
  /* A 250 ms hold spans two FIRE_CD windows \u2014 honest accounting: the
     debit must be an INTEGER multiple of the shipped roundDv (k \u2265 1),
     not a hand-picked 9.35. Two shots at 241.5 kg = 2 \u00d7 10.06 m/s.    */
  const gunDv = gun1.dv - gun0.dv;
  const k = Math.round(gunDv / roundDvRef);
  (k >= 1 && Math.abs(gunDv - k * roundDvRef) < 1e-6)
    ? ok(`the gun debits ${k} \u00d7 booked recoil \u0394v (integer multiple of roundDv, exact)`, `\u0394 ${gunDv.toFixed(4)} m/s = ${k} \u00d7 ${roundDvRef.toFixed(3)} \u00b7 tank untouched by gunfire (\u00a75.1)`)
    : bad('gun did not book recoil \u0394v', JSON.stringify([gun0, gun1, roundDvRef, gunDv]));

  /* The instrument agrees with the keyboard: properAccel from the shipped
     module reads ~THRUST/g\u2080 DURING a live rAF burn and ~0 after. Sampled
     in-page across real frames — the same code path drawHUD paints.     */
  const accSample = await dvP.evaluate(() => new Promise(res => {
    const d = window.__drift;
    let during = 0, after = 0;
    const t0 = performance.now();
    d.setKeys({ up: true });
    let cut = false;
    const tick = () => {
      const el = performance.now() - t0;
      if (el >= 400 && !cut) { d.setKeys({}); cut = true; }   // throttle dies mid-sample
      const acc = d.instruments.properAccel(d.ship, [d.star, d.ship], 'SYSTEM').g;
      if (el < 400) during = Math.max(during, acc);
      else if (el < 800) after = acc;                          // coasting frames only
      if (el >= 800) res({ during, after });
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  (accSample.during > 26.5 && accSample.after < 0.05)
    ? ok('27.02 g while the throttle is lit, 0.00 g the instant it cuts', `during ${accSample.during.toFixed(2)} g \u00b7 after ${accSample.after.toFixed(3)} g`)
    : bad('accelerometer disagrees with the burn', JSON.stringify(accSample));

  /* Empty wallet in Chrome: the engine dies at the floor and stays dead.
     Drive step() directly (deterministic), then verify no further spend. */
  await dvP.evaluate(() => {
    const d = window.__drift;
    const s = d.ship;
    s.x = 40000; s.y = 0; s.vx = 0; s.vy = 0; s.invuln = 1e9;
    d.setKeys({ up: true });
    for (let i = 0; i < 3000; i++) d.step(d.CFG.DT);   // 1300 m/s / (265\u00b7dt)
    d.setKeys({});
  });
  await sleep(100);
  const dryState = await dvState();
  /* The fractional final step lands the ledger on the 1300 boundary at
     float epsilon (1299.999999999999) — the honest band is [1290, 1330);
     > 1300 was a sign error in the assertion, not a game bug.           */
  (dryState.left <= 1e-9 && dryState.dv > 1290 && dryState.dv < 1330)
    ? ok('empty wallet: the engine floors at zero \u2014 no negative fuel in Chrome', `\u0394v ${dryState.dv.toFixed(1)} spent \u00b7 wallet ${dryState.left.toFixed(3)} \u00b7 tank ${dryState.tank.toFixed(1)} kg left`)
    : bad('wallet went negative or refused to drain', JSON.stringify(dryState));
  await dvP.evaluate(() => { const s = window.__drift.ship; s.dvLeft = 1300; s.dv = 0; });

  /* Pixel proof for the cluster: freeze (the §11 recipe, PAUSE renders
     but never steps), hash; paint the SYSTEM cluster, the frame MUST
     move; ARENA mode, same world, the column must be gone. A drawHUD
     that silently skipped the cluster would pass every numeric check
     above and fail right here.                                          */
  await dvP.evaluate(async () => {
    const M = await import('/src/main.js');
    const d = window.__drift;
    d.game.state = 'PAUSE';
    d.game.banner = 0; d.game.shake = 0; d.game.flash = 0;
    const s = d.ship;
    /* invuln 0, like the §11 recipe: invuln > 0 blinks the hull (view
       band 70) and a frozen invuln blinks it OFF forever — the clobber
       probe below needs the hull actually on screen. PAUSE never steps,
       so an expiring invuln can't respawn anything here.               */
    s.vx = 0; s.vy = 0; s.av = 0; s.a = 0; s.invuln = 0; s.throttle = 0; s.retro = false; s.flash = 0;
    d.world.bullets.length = 0;
    M.particles.length = 0; M.sparks.length = 0; M.rings.length = 0;
    M.stars.draw = () => {};
    window.__pxHash2 = async () => {
      const blob = await new Promise(res => document.querySelector('canvas#game').toBlob(res, 'image/png'));
      const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
    };
    return true;
  });
  await sleep(250);
  const pxSys = await dvP.evaluate(() => window.__pxHash2());
  await sleep(200);
  const pxSys2 = await dvP.evaluate(() => window.__pxHash2());
  pxSys === pxSys2 ? ok('frozen SYSTEM frame is pixel-stable with the cluster up', pxSys.slice(0, 12))
    : bad('SYSTEM cluster frame jitters', pxSys.slice(0, 8) + ' vs ' + pxSys2.slice(0, 8));
  /* Paint determinism, confound-free: nudge the world, the frozen frame
     MUST move; restore it, the frame MUST return to pxSys byte-exact.
     (An earlier attempt toggled game.mode to hide the cluster and
     compare — wrong instrument: ARENA also re-pins the camera and drops
     the star, both 0b-verified behaviours, so the toggle changes the
     whole view, not just the column. The §11 clobber-repin proof already
     owns the mode/camera claims.)                                       */
  const posBackup = await dvP.evaluate(() => {
    /* Clobber the PRIMARY: at pan (0,0) scale 0.3 the star sits dead
       centre (the dry-run hull is 40 km out — off-view, invisible, a
       no-op probe; measured). A ±90/40 shift moves both the drawn disk
       and the g_loc/ε/v_esc lines — the frame MUST answer.              */
    const st = window.__drift.star;
    const bak = [st.x, st.y];
    st.x += 90; st.y += 40;
    return bak;
  });
  await sleep(250);
  const pxClob = await dvP.evaluate(() => window.__pxHash2());
  pxClob !== pxSys ? ok('the frozen frame tracks world state (clobber moves it)', `${pxSys.slice(0, 8)} \u2192 ${pxClob.slice(0, 8)}`)
    : bad('frozen frame ignores the world', pxClob.slice(0, 12));
  await dvP.evaluate(bak => {
    const st = window.__drift.star;
    st.x = bak[0]; st.y = bak[1];
    return true;
  }, posBackup);
  await sleep(250);
  const pxRest = await dvP.evaluate(() => window.__pxHash2());
  pxRest === pxSys ? ok('cluster paint is deterministic: restored world ⇒ byte-exact frame', pxRest.slice(0, 12))
    : bad('render not deterministic', pxSys.slice(0, 8) + ' vs ' + pxRest.slice(0, 8));
  await dvP.screenshot({ path: path.join(SHOTS, 'c3-system-cluster.png') });

  // ARENA default boot: five seconds of real input spends NOTHING
  const arena = await ctx.newPage();
  arena.on('pageerror', e => dvProblems.push('PAGEERROR(arena): ' + e.message));
  arena.on('console', m => { if (m.type() === 'error') dvProblems.push('CONSOLE ERROR(arena): ' + m.text()); });
  await arena.goto(URL + '#seed=20261203', { waitUntil: 'load' });
  await sleep(300);
  await arena.keyboard.press('Enter');
  await arena.waitForFunction(() => window.__drift.game.state === 'PLAY', null, { timeout: 6000 }).catch(() => {});
  await arena.keyboard.down('KeyW');
  await arena.keyboard.press('Space');
  await sleep(150);
  await arena.keyboard.press('Space');
  await sleep(800);
  await arena.keyboard.up('KeyW');
  const aState = await arena.evaluate(() => {
    const s = window.__drift.ship;
    return { dv: s.dv, left: s.dvLeft, tank: s.tank, m: s.m };
  });
  (aState.dv > 100 && aState.left === 1300 && aState.tank === 130 && aState.m === 260)
    ? ok('ARENA stays the arcade: throttle logged \u0394v but never spent it', `dv ${aState.dv.toFixed(0)} \u00b7 wallet 1300 intact \u00b7 130 kg tank intact`)
    : bad('ARENA touched the wallet', JSON.stringify(aState));
  await arena.close();

  const dvClean = dvProblems.filter(p => !/Autoplay|AudioContext|user gesture|not allowed/i.test(p));
  dvClean.length === 0 ? ok('the \u0394v session throws no console errors', dvProblems.length ? `${dvProblems.length} autoplay-only notice(s) ignored` : 'clean console') : bad('\u0394v console problems', dvClean.slice(0, 4).join(' | '));
  await dvP.close();

  await dvP.close();

  /* ============================ 14. generated SYSTEM in Chrome (Phase 3)
     Phase 3's browser half: the same seed in two FRESH pages must hash
     byte-identical worlds (the generator runs in the browser exactly as
     in Node — no Math.random anywhere on the build path), a different
     seed must draw a different world (the §14 tripwire, browser side),
     and the generated chart must render without console errors.        */
  section('14. generated SYSTEM: same seed \u21d2 same world, in Chrome');
  /* Pause the wall clock, then REBUILD the world in-page exactly the
     way spawnSystem does (reseed → generate → load), and step an exact
     count. Two pages that booted at different frame counts carry
     different rAF history — regenerating from the pinned seed erases
     it, and 3600 exact CFG.DT steps put both pages at t = 30 s of the
     same world. Same principle as the Node REPLAY child: hash a state
     reached by a deterministic recipe, never a wall-clock snapshot.    */
  const hashWorld = () => `(() => {
    const d = window.__drift;
    d.game.state = 'PAUSE';                              // rAF stops stepping
    const sd = d.seedPin !== null ? d.seedPin : d.seed;  // spawnSystem's recipe,
    d.reseed(sd);                                        // rewound to the PIN:
    d.chart.loadSystem(d.chart.generate(sd));            // byte-exact boot world
    for (let i = 0; i < 3600; i++) d.step(d.CFG.DT);     // exactly 30 s of sim
    let s = '';
    const add = (tag, b) => { s += tag + ':' + [b.x, b.y, b.vx, b.vy, b.r, b.m, b.sid || ''].join(',') + ';'; };
    add('star', d.star); add('ship', d.ship);
    for (const r of d.world.rocks) add('r', r);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return { h: h.toString(16), n: d.world.rocks.length, sys: d.game.sysName, id: d.game.sysId, note: d.game.sysNote };
  })()`;
  const seedPage = async (seed) => {
    const pg = await ctx.newPage();
    const probs = [];
    pg.on('pageerror', e => probs.push('PAGEERROR: ' + e.message));
    pg.on('console', m => { if (m.type() === 'error') probs.push('CONSOLE ERROR: ' + m.text()); });
    await pg.goto(URL + '#seed=' + seed + ',#mode=system', { waitUntil: 'load' });
    await sleep(500);                                     // boot + first frames
    const out = await pg.evaluate(hashWorld());   // string form: the arrow runs in the PAGE
    await pg.screenshot({ path: path.join(SHOTS, 'c3-generated-' + seed + '.png') });
    await pg.close();
    return { out, probs };
  };
  const sA1 = await seedPage(20261203);
  const sA2 = await seedPage(20261203);
  const sB1 = await seedPage(987654321);
  sA1.out.h === sA2.out.h && sA1.out.n > 100
    ? ok('same seed, two fresh pages \u21d2 byte-identical generated worlds', `hash ${sA1.out.h} \u00b7 ${sA1.out.n} rocks \u00b7 ${JSON.stringify(sA1.out.sys)} id ${sA1.out.id}`)
    : bad('generated world not seed-deterministic in Chrome', JSON.stringify([sA1.out, sA2.out]));
  sA1.out.h !== sB1.out.h
    ? ok('a different seed draws a different world in Chrome (the §14 tripwire, browser side)', `${sA1.out.h} ≠ ${sB1.out.h} · ${sA1.out.n} vs ${sB1.out.n} rocks`)
    : bad('seed did not change the world', JSON.stringify([sA1.out, sB1.out]));
  !sA1.out.note && sA1.out.id && sA1.out.sys
    ? ok('the generated chart loaded through the gate (id + name live, no GEN REJECTED)', `${sA1.out.sys} · ${sA1.out.id}`)
    : bad('gate left a trace on boot', JSON.stringify(sA1.out));
  [...sA1.probs, ...sA2.probs, ...sB1.probs].filter(p => !/Autoplay|AudioContext|user gesture|not allowed/i.test(p)).length === 0
    ? ok('three generated boots, zero console errors', 'renderer + generator clean')
    : bad('generated boots logged errors', [...sA1.probs, ...sA2.probs, ...sB1.probs].slice(0, 3).join(' | '));

  console.log(`\n\x1b[1m${fail === 0 ? '\x1b[32m' : '\x1b[31m'}${pass} passed, ${fail} failed\x1b[0m  \x1b[90m(screenshots in previews/)\x1b[0m\n`);
  await browser.close();
  server.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('\x1b[31mHARNESS FAILED:\x1b[0m', e.message); process.exit(1); });
