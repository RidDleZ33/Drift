/* Solver-only probe: replicate step()'s contact phase and print every
   sequential-impulse iteration for a symmetric head-on. A dead-centre hit of
   two circles has vt = 0, so jt must stay exactly 0 — anything else is the
   bug.                                                                        */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, W, Rock, contacts, testPair, solveContact, broadphase, wrapDelta } = T;
game.sandbox = true; game.state = 'PLAY';
world.rocks.length = 0; world.bullets.length = 0; world.ship = null;

function exact(b) {
  const m = (4 / 3) * Math.PI * CFG.DENSITY * Math.pow(b.r, 3);
  b.setMass(m); b.setInertia(0.4 * m * b.r * b.r); b.av = 0;
  return b;
}
const a = exact(new Rock(420, 360, 1)); a.vx = 280; a.vy = 0; a.av = 0;
const b = exact(new Rock(760, 360, 1)); b.r = a.r; exact(b); b.vx = -280; b.vy = 0; b.av = 0;
world.rocks.push(a, b);

const e = (x) => x.ke();
const KE0 = e(a) + e(b);
let prevGap = a.x + a.r - (b.x - b.r);
for (let i = 0; i < 200; i++) {
  // integrate exactly like step()
  a.x += a.vx * CFG.DT; b.x += b.vx * CFG.DT;
  a.a += a.av * CFG.DT; b.a += b.av * CFG.DT;
  const gap = a.x + a.r + b.r - b.x;
  const first = gap > 0 && prevGap <= 0;
  prevGap = gap;
  if (!first) continue;
  console.log('FIRST CONTACT at step', i, 'gap', gap.toFixed(3));
  contacts.length = 0;
  let contactN = 0;
  const list = broadphase.collect();
  for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) if (testPair(list[p], list[q])) contactN++;
  const c = contacts[0];
  console.log('  n', c.nx.toFixed(4), c.ny.toFixed(4), 'pen', c.pen.toFixed(3),
    'approach', c.approach.toFixed(2), 'target', c.target.toFixed(2));
  console.log('  rA (centre->contact)', (c.px - a.x).toFixed(3), (c.py - a.y).toFixed(3),
    '| rB', (c.px - b.x).toFixed(3), (c.py - b.y).toFixed(3));
  for (let it = 0; it < 4; it++) {
    const before = { avx: a.vx, avy: a.vy, aaw: a.av, bvx: b.vx, bvy: b.vy, bbw: b.av };
    solveContact(c);
    const nx = c.nx, ny = c.ny, tx = -ny, ty = nx;
    const rax = c.px - a.x, ray = c.py - a.y, rbx = c.px - b.x, rby = c.py - b.y;
    const dvy = (b.vy + b.av * rbx) - (a.vy + a.av * rax);
    const dvx = (b.vx - b.av * rby) - (a.vx - a.av * ray);
    console.log('  it', it,
      'jn', (c.jn / 1e11).toFixed(5), 'jt', (c.jt / 1e11).toFixed(5), 'muJn', (CFG.MU * c.jn / 1e11).toFixed(5));
    console.log('     post-v: a', a.vx.toFixed(2), a.vy.toExponential(2), 'w', a.av.toFixed(4),
      '| b', b.vx.toFixed(2), b.vy.toExponential(2), 'w', b.av.toFixed(4),
      '| vt(after)', dvy.toFixed(3), 'vn(after)', dvx.toFixed(2));
  }
  console.log('  KE', ((e(a) + e(b)) / KE0 * 100).toFixed(1) + '%',
    ' L_total', (((a.I * a.av) + (b.I * b.av)) / 1e11).toFixed(4), 'e11 kg m²/s');
  break;
}
