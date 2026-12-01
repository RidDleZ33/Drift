const T = require('./stub').install({ hash: '#fast' });
const { world, W, CFG, step, game, contacts } = T;
game.state = 'PLAY';
const s = world.ship; s.invuln = 1e9;
let blown = false;
for (let i = 0; i < 400 && !blown; i++) {
  // snapshot velocities before
  const before = [...world.rocks, ...world.bullets, s].map(b => ({ b, v: b.speed() }));
  step(CFG.DT);
  for (const rec of before) {
    const now = rec.b.speed();
    if (now > 1500 && isFinite(now)) {
      const b = rec.b;
      console.error('EXPLODED at step ' + i + ': ' + b.kind + (b.tier !== undefined ? ' tier' + b.tier : '') +
        ' id' + b.id + ' v ' + rec.v.toFixed(1) + ' -> ' + now.toFixed(1) + ' m/s, av=' + b.av.toFixed(2) +
        ' r=' + b.r.toFixed(1) + ' m=' + b.m.toExponential(2));
      console.error('  world rocks=' + world.rocks.length + ' bullets=' + world.bullets.length +
        ' field=' + game.field + ' kills=' + game.kills + ' contacts=' + contacts.length);
      // how many contacts involved this body this step?
      let dup = 0;
      for (let k = 0; k < contacts.length; k++) { const c = contacts[k]; if (!c.a) break; if (c.a === b || c.b === b) dup++; }
      console.error('  contacts involving it: ' + dup);
      blown = true; break;
    }
    if (!isFinite(now)) { console.error('NaN at step ' + i + ' on ' + b_kind(rec.b)); blown = true; break; }
  }
}
function b_kind(b){return b.kind;}
console.error('final: rocks=' + world.rocks.length + ' field=' + game.field + ' shipv=' + s.speed().toExponential(2) + ' maxRock=' +
  world.rocks.reduce((m,r)=>Math.max(m,r.speed()),0).toExponential(2));
process.exit(0);
