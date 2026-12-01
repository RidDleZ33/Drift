/* Section-6 repro: run the stubbed world the same way physics-test.js does,
   then audit every impulse the solver applies to find any momentum that does
   not come in equal-and-opposite pairs. */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, step, Rock, solvePoint, contacts } = T;
game.sandbox = true;

/* Monkeypatch solvePoint to log the impulse it applies, and check the pair
   bookkeeping: does m*dv cancel? */
let badPair = 0, worstPair = 0, calls = 0;
const wrapped = function (c, i) {
  const A = c.a, B = c.b;
  const before = { avx: A.vx, avy: A.vy, bvx: B.vx, bvy: B.vy, aav: A.av, bav: B.av };
  solvePoint(c, i);
  calls++;
  // linear momentum change of the pair
  const dpx = A.m * (A.vx - before.avx) + B.m * (B.vx - before.bvx);
  const dpy = A.m * (A.vy - before.avy) + B.m * (B.vy - before.bvy);
  const p = Math.hypot(dpx, dpy);
  if (p > 1) { badPair++; if (p > worstPair) worstPair = p; }
};

game.state = 'PLAY';
const s3 = world.ship;
s3.x = 300; s3.y = 300; s3.vx = 0; s3.vy = 0; s3.av = 0; s3.invuln = 1e9;
world.rocks.length = 0; world.bullets.length = 0;
const o = new Rock(0, 0, 1);
o.x = s3.x + s3.r + o.r - 10; o.y = s3.y + 3;
o.vx = 0; o.vy = 0; o.av = 0;
world.rocks.push(o);

const sumP = () => {
  let px = 0, py = 0;
  const all = [s3, o];
  for (const b of all) { px += b.m * b.vx; py += b.m * b.vy; }
  return Math.hypot(px, py);
};
console.log('start |p| =', sumP().toExponential(3), ' ship x', s3.x.toFixed(1), ' rock x', o.x.toFixed(1), ' rock r', o.r.toFixed(1));
let prev = sumP();
for (let i = 0; i < 600; i++) {
  step(CFG.DT);
  const p = sumP();
  if (p > 1e-6 && i < 6) console.log('  step', i, '|p| =', p.toExponential(3), ' ship vx', s3.vx.toExponential(3), ' rock vx', o.vx.toExponential(5), ' ship.x', s3.x.toFixed(1), ' rock.x', o.x.toFixed(1));
  prev = p;
}
console.log('end   |p| =', sumP().toExponential(3), ' ship x', s3.x.toFixed(1), ' rock x', o.x.toFixed(1),
  ' ship v', s3.vx.toExponential(3), s3.vy.toExponential(3), ' rock v', o.vx.toExponential(3), o.vy.toExponential(3));
console.log('rocks in world:', world.rocks.length, ' ship is world.ship:', world.ship === s3);
