/* Trace of physics-test section 6 run in the exact same process order. */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, W, CFG, step, Rock, Bullet, fracture, resetWorld, setKeys } = T;
function simFor(sec) { const n = Math.round(sec / CFG.DT); for (let i = 0; i < n; i++) step(CFG.DT); }
function clearWorld(keepShip) { world.rocks.length = 0; world.bullets.length = 0; if (!keepShip) world.ship = null; setKeys({}); game.state = 'PLAY'; }
function exact(b) { const m = (4 / 3) * Math.PI * CFG.DENSITY * Math.pow(b.r, 3); b.setMass(m); b.setInertia(0.4 * m * b.r * b.r); return b; }

/* section 5 replay */
clearWorld();
const tar = exact(new Rock(640, 360, 2)); tar.av = 0;
const ram = exact(new Rock(300, 360, 1)); ram.vx = -300; ram.av = 0;
tar.y = 360; ram.y = 360 + tar.r * 0.55;
world.rocks.push(tar, ram);
let spun = false;
for (let i = 0; i < 800 && !spun; i++) { step(CFG.DT); spun = Math.abs(tar.av) > 0.02; }
console.log('after section 5: rocks', world.rocks.length, 'tar', tar.dead, 'ram', ram.dead, 'ship?', !!world.ship);

/* section 6 replay */
resetWorld();
const s3 = world.ship;
s3.x = 300; s3.y = 300; s3.vx = 0; s3.vy = 0; s3.av = 0; s3.invuln = 1e9;
world.rocks.length = 0; world.bullets.length = 0;
const overlapper = new Rock(0, 0, 1);
overlapper.x = s3.x + s3.r + overlapper.r - 10; overlapper.y = s3.y + 3;
overlapper.vx = 0; overlapper.vy = 0; overlapper.av = 0;
world.rocks.push(overlapper);
console.log('start: rocks', world.rocks.length, 'ship', !!world.ship, 'ship.dead', s3.dead);
for (let i = 0; i < 600; i++) {
  step(CFG.DT);
  if (i % 40 === 0 || i === 599) {
    const px = s3.m * s3.vx + overlapper.m * overlapper.vx;
    console.log('step', String(i).padStart(3),
      'p_x', px.toExponential(3),
      '| shipDead', s3.dead, 'rockDead', overlapper.dead,
      '| rocks', world.rocks.length, 'bullets', world.bullets.length,
      '| s3 in rocks?', world.rocks.indexOf(s3),
      '| s3', s3.x.toFixed(1), s3.y.toFixed(1), 'v', s3.vx.toExponential(2), s3.vy.toExponential(2),
      '| rk', overlapper.x.toFixed(1), overlapper.y.toFixed(1), 'v', overlapper.vx.toExponential(2), overlapper.vy.toExponential(2));
  }
}
const finalPx = world.rocks.concat(world.bullets).reduce((s, b) => s + b.m * b.vx, 0) + (world.ship ? world.ship.m * world.ship.vx : 0);
console.log('FINAL assertion reads only s3+overlapper:', (s3.m * s3.vx + overlapper.m * overlapper.vx).toExponential(3));
console.log('FINAL all-bodies momentum (bullets?):', finalPx.toExponential(3), 'bullets', world.bullets.length, 'ship === s3', world.ship === s3);
