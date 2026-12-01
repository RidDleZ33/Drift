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

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'previews');
const URL = 'file://' + path.join(ROOT, 'index.html');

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

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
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
  boot.hooked ? ok('game.js boots and exposes its test surface') : bad('window.__drift missing — script threw or did not run');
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
    return { m: s.m };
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

  console.log(`\n\x1b[1m${fail === 0 ? '\x1b[32m' : '\x1b[31m'}${pass} passed, ${fail} failed\x1b[0m  \x1b[90m(screenshots in previews/)\x1b[0m\n`);
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('\x1b[31mHARNESS FAILED:\x1b[0m', e.message); process.exit(1); });
