/* Deterministic symmetric head-on: spin must stay ~0, energy must not grow.
   Usage: node dev/probe.js [seed]                                            */
let _s = Number(process.argv[2] || 7) | 0 || 7;
Math.random = () => { _s ^= _s << 13; _s ^= _s >>> 17; _s ^= _s << 5; _s |= 0; return (_s >>> 0) / 4294967296; };

const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, step, Rock, contacts } = T;
game.sandbox = true; game.state = 'PLAY';
world.rocks.length = 0; world.bullets.length = 0; world.ship = null;
function exact(b) {
  const m = (4 / 3) * Math.PI * CFG.DENSITY * Math.pow(b.r, 3);
  b.setMass(m); b.setInertia(0.4 * m * b.r * b.r);
  return b;
}
const a = exact(new Rock(500, 360, 1)); a.av = 0; a.vx = 280; a.vy = 0;
const b = new Rock(740, 360, 1); b.r = a.r; exact(b); b.av = 0; b.vx = -280; b.vy = 0;
world.rocks.push(a, b);
console.log('seed', process.argv[2] || 7, '| r', a.r.toFixed(2), 'm', a.m.toExponential(3),
  'e', a.e, '| BOUNCE_MIN', CFG.BOUNCE_MIN, 'slop', CFG.POS_SLOP, 'baum/dt', (CFG.POS_BAUMGARTE / CFG.DT).toFixed(1));
const ke0 = a.ke() + b.ke();
const p0 = a.m * a.vx + b.m * b.vx;
let touched = false;
for (let i = 0; i < 50; i++) {
  step(CFG.DT);
  const d = Math.abs(b.x - a.x);
  const c = contacts[0];
  const inContact = c && c.a;
  if (inContact) touched = true;
  if (inContact || !touched) {
    console.log(
      'i', String(i).padStart(2),
      'gap', d.toFixed(2).padStart(7),
      'va', a.vx.toFixed(1).padStart(7), 'vb', b.vx.toFixed(1).padStart(7),
      '|va|/280', (Math.abs(a.vx) / 280).toFixed(3),
      'w.a', a.av.toExponential(2).padStart(9), 'w.b', b.av.toExponential(2).padStart(9),
      'KE/KE0', ((a.ke() + b.ke()) / ke0).toFixed(3),
      'p/p0', ((a.m * a.vx + b.m * b.vx) / p0).toFixed(6),
      inContact ? 'pen ' + c.pen.toFixed(2).padStart(6) + ' target ' + c.target.toFixed(1).padStart(6) +
        ' approach ' + c.approach.toFixed(1).padStart(6) +
        ' jn ' + (c.jn / 1e11).toFixed(2) + ' jt ' + (c.jt / 1e11).toFixed(3) +
        ' n ' + contacts.length : ''
    );
  }
}
console.log('final |va|', Math.abs(a.vx).toFixed(1), 'analytic e*280 =', (280 * a.e).toFixed(1),
  ' spin a', a.av.toExponential(2), ' spin b', b.av.toExponential(2));
