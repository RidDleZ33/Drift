/* Patch physics-test section 6 with an accurate (live-contact) trace. */
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '_patched-test.js');
let src = fs.readFileSync(path.join(__dirname, 'physics-test.js'), 'utf8');

src = src.replace(
  `let shoveSpeed = 0;
for (let i = 0; i < 600; i++) {
  step(CFG.DT);`,
  `let shoveSpeed = 0;
console.log('   DBG setup: rocks', world.rocks.length, 'bullets', world.bullets.length,
  'ship', s3.x, s3.y, 'v', s3.vx, s3.vy, 'invuln', s3.invuln, 'r', s3.r,
  '| rock', overlapper.x.toFixed(1), overlapper.y.toFixed(1), 'r', overlapper.r.toFixed(1), 'hp', overlapper.hp, 'keys?', JSON.stringify(typeof keys !== 'undefined' ? keys : null));
for (let i = 0; i < 600; i++) {
  const dbgRocks = world.rocks.length, dbgB = world.bullets.length;
  step(CFG.DT);
  if (i < 3 || (i % 100 === 0)) {
    console.log('   DBG step', String(i).padStart(3),
      '| liveContacts', T.liveContacts().map(c => c.a.kind + '/' + c.b.kind + ' appr=' + c.approach.toFixed(1) + ' tgt=' + c.target.toFixed(1) + ' pen=' + c.pen.toFixed(2)).join(' ;; '),
      '| rocks', dbgRocks + '->' + world.rocks.length, 'bullets', dbgB + '->' + world.bullets.length,
      '| rock.dead', overlapper.dead, 'hp', overlapper.hp.toFixed(3), 'v', overlapper.vx.toExponential(2),
      '| ship v', s3.vx.toFixed(2), s3.vy.toFixed(2), 'hull', s3.hull.toFixed(0), 'dead', s3.dead,
      '| p_x', (overlapper.m * overlapper.vx + s3.m * s3.vx).toExponential(2));
  }`);

fs.writeFileSync(OUT, src);
require(OUT);
