/* Where does the energy go (in)? Symmetric head-on, every solver quantity
   printed per step: normal/tangential impulse, targets, spin, KE split.     */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, step, Rock, contacts } = T;
game.sandbox = true; game.state = 'PLAY';
world.rocks.length = 0; world.bullets.length = 0; world.ship = null;

function exact(b) {
  const m = (4 / 3) * Math.PI * CFG.DENSITY * Math.pow(b.r, 3);
  b.setMass(m); b.setInertia(0.4 * m * b.r * b.r); b.av = 0;
  return b;
}
const a = exact(new Rock(420, 360, 1)); a.vx = 280; a.vy = 0;
const b = exact(new Rock(760, 360, 1)); b.r = a.r; exact(b); b.vx = -280; b.vy = 0;
world.rocks.push(a, b);

const KE0 = a.ke() + b.ke();
const fmtE = n => (n / 1e12).toFixed(2) + 'T';
console.log('r', a.r.toFixed(3), 'm', (a.m / 1e6).toFixed(1) + 'M', 'I', (a.I / 1e11).toFixed(3) + 'e11');
console.log('KE0', fmtE(KE0), ' spinKE0', fmtE(0.5 * a.I * a.av * a.av * 2));

function keParts(x) {
  const t = 0.5 * x.m * (x.vx * x.vx + x.vy * x.vy);
  const r = 0.5 * x.I * x.av * x.av;
  return [t, r];
}

for (let i = 0; i < 140; i++) {
  step(CFG.DT);
  const c = contacts[0];
  const inContact = (a.x + a.r + b.r - b.x) > 0;
  if (!inContact && i % 10) continue;   // skip quiet steps, keep cadence
  const [ta, ra] = keParts(a), [tb, rb] = keParts(b);
  const ke = ta + tb + ra + rb;
  const row = [
    'step', String(i).padStart(2),
    'gap', (Math.abs(a.x - b.x) - a.r - b.r).toFixed(2).padStart(7),
    'a', a.x.toFixed(1).padStart(7), 'v', a.vx.toFixed(1).padStart(7), 'w', a.av.toFixed(3).padStart(8),
    'b', b.x.toFixed(1).padStart(7), 'v', b.vx.toFixed(1).padStart(7), 'w', b.av.toFixed(3).padStart(8),
  ].join(' ');
  if (!c || !c.a) { console.log(row, '| no contact  KE', fmtE(ke), '(' + (100 * ke / KE0).toFixed(1) + '%)'); continue; }
  console.log(row);
  console.log('        contact n', c.nx.toFixed(4), c.ny.toFixed(4),
    'p', c.px.toFixed(1), c.py.toFixed(1), 'pen', c.pen.toFixed(3),
    'appr', c.approach.toFixed(1), 'target', c.target.toFixed(1),
    'jn', (c.jn / 1e11).toFixed(4), 'jt', (c.jt / 1e11).toFixed(4), 'muJn', (CFG.MU * c.jn / 1e11).toFixed(4));
  console.log('        KE', fmtE(ke), '(' + (100 * ke / KE0).toFixed(1) + '%)',
    'trans', fmtE(ta + tb), 'rot', fmtE(ra + rb),
    ' rotA', fmtE(ra), 'rotB', fmtE(rb));
}
console.log('final', a.vx.toFixed(1), b.vx.toFixed(1), 'w', a.av.toFixed(3), b.av.toFixed(3),
  'KE', fmtE(a.ke() + b.ke()), '/', fmtE(KE0));
