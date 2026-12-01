/* Replicates physics-test section 6 and reports what actually changes the
   momentum of the ship+rock pair (should stay exactly 0).                   */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, step, Rock, resetWorld, setKeys } = T;
game.sandbox = true;
resetWorld();
game.state = 'PLAY';
const s3 = world.ship;
s3.x = 300; s3.y = 300; s3.vx = 0; s3.vy = 0; s3.av = 0; s3.invuln = 1e9;
world.rocks.length = 0; world.bullets.length = 0; setKeys({});
const overlapper = new Rock(0, 0, 1);
overlapper.x = s3.x + s3.r + overlapper.r - 10; overlapper.y = s3.y + 3;
overlapper.vx = 0; overlapper.vy = 0; overlapper.av = 0;
world.rocks.push(overlapper);

const p = () => ({ x: s3.m * s3.vx + overlapper.m * overlapper.vx, y: s3.m * s3.vy + overlapper.m * overlapper.vy });
console.log('t=0  p', p().x.toFixed(4), p().y.toFixed(4), 'shipDead', s3.dead, 'rockDead', overlapper.dead, 'rocks', world.rocks.length);
for (let i = 0; i < 600; i++) {
  step(CFG.DT);
  const q = p();
  if (Math.abs(q.x) > 1e-9 || Math.abs(q.y) > 1e-9 || s3.dead || overlapper.dead || world.rocks.length !== 1) {
    console.log('step', i, 'p', q.x.toExponential(3), q.y.toExponential(3),
      '| ship dead', s3.dead, 'hull', s3.hull.toFixed(1), 'v', s3.vx.toFixed(3), s3.vy.toFixed(3),
      '| rock dead', overlapper.dead, 'v', overlapper.vx.toFixed(3), overlapper.vy.toFixed(3),
      '| bodies', world.rocks.length, world.bullets.length, '| rocks[0]===overlapper', world.rocks[0] === overlapper);
    break;
  }
}
console.log('end  p', p().x.toExponential(3), p().y.toExponential(3),
  'ship', s3.x.toFixed(1), s3.y.toFixed(1), 'v', s3.vx.toExponential(2), s3.vy.toExponential(2),
  '| rock', overlapper.x.toFixed(1), overlapper.y.toFixed(1), 'v', overlapper.vx.toExponential(2), overlapper.vy.toExponential(2),
  '| rocks', world.rocks.length, 'ship.dead', s3.dead, 'rock.dead', overlapper.dead);
