/* Step-by-step across first contact: what creates the transverse velocity? */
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
console.log('r_a', a.r.toFixed(3), 'r_b', b.r.toFixed(3), 'y_a', a.y, 'y_b', b.y, 'm_a', a.m.toFixed(0), 'm_b', b.m.toFixed(0));

for (let i = 30; i < 38; i++) {
  const pre = { ax: a.x, ay: a.y, avx: a.vx, avy: a.vy, aav: a.av, bx: b.x, by: b.y, bvx: b.vx, bvy: b.vy, bav: b.av };
  step(CFG.DT);
  const c = contacts[0];
  console.log('--- step', i);
  console.log('   before: a', pre.ax.toFixed(2), pre.ay.toFixed(2), 'v', pre.avx.toFixed(2), pre.avy.toFixed(3), 'w', pre.aav.toFixed(4),
    '| b', pre.bx.toFixed(2), pre.by.toFixed(2), 'v', pre.bvx.toFixed(2), pre.bvy.toFixed(3), 'w', pre.bav.toFixed(4));
  console.log('   after : a', a.x.toFixed(2), a.y.toFixed(2), 'v', a.vx.toFixed(2), a.vy.toFixed(3), 'w', a.av.toFixed(4),
    '| b', b.x.toFixed(2), b.y.toFixed(2), 'v', b.vx.toFixed(2), b.vy.toFixed(3), 'w', b.av.toFixed(4));
  for (let k = 0; k < contacts.length; k++) {
    const cc = contacts[k];
    if (!cc.a) break;
    console.log('   contact', k, cc.a === a ? 'a-b' : cc.a === b ? 'b-a' : '?',
      'n', cc.nx.toFixed(4), cc.ny.toFixed(4), 'pen', cc.pen.toFixed(3),
      'approach', cc.approach.toFixed(2), 'target', cc.target.toFixed(2),
      'jn', (cc.jn / 1e11).toFixed(4), 'jt', (cc.jt / 1e11).toFixed(4),
      'mu*jn', (CFG.MU * cc.jn / 1e11).toFixed(4));
  }
}
