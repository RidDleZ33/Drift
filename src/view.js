/* DRIFT band 70-71 — render + HUD. Drawing only: reads state, never
   mutates physics (ARCH §4 rule 3). The viewport trio {canvas, ctx, W} is
   no longer imported by symbol — it arrives in a `vp` struct threaded
   through every entry point (ARCH §8.2, cut folded in by Phase 0b): the
   render band holds zero DOM bindings, and the one module that reads them
   at top level is main.js, the proven entry point. World-space passes go
   through the band-05 camera; ARENA pins it to the identity transform, so
   ARENA pixels are the pre-0b pixels, exactly. */
import { TAU, CFG, lerp, rnd, pick, fmt, clamp, wrapDelta, wrapPI } from './cfg.js';
import { PAL, particles, sparks, rings } from './bodies.js';
import { world } from './world.js';
import { game, TOUCH } from './state.js';
import { camera, apply as cameraApply, screenToWorld } from './05-camera.js';
import { readouts, elements } from './instruments.js';
import { predictArc } from './rails.js';
import { gravityConfig } from './gravity.js';
/* @region 70:render — resize + drawRock/drawShip/drawBullet/render */
/* ==========================================================================
   RENDER
   ========================================================================== */
function resize(vp) {
  const { canvas, W } = vp;
  W.w = innerWidth; W.h = innerHeight;
  W.dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(W.w * W.dpr);
  canvas.height = Math.round(W.h * W.dpr);
  canvas.style.width = W.w + 'px';
  canvas.style.height = W.h + 'px';
  stars.build(W);
}
/* ------------------------------------------------------------ star field --- */
const stars = {
  layers: [],
  build(W) {
    this.layers = [[], [], []];
    const n = Math.round((W.w * W.h) / 5200);
    for (let L = 0; L < 3; L++) {
      const c = n * (L === 0 ? 0.55 : L === 1 ? 0.3 : 0.15);
      for (let i = 0; i < c; i++) {
        this.layers[L].push({
          x: rnd(W.w * 1.6), y: rnd(W.h * 1.6),
          s: L === 2 ? rnd(1.2, 2.4) : L === 1 ? rnd(0.8, 1.4) : rnd(0.4, 0.9),
          t: rnd(TAU), hue: rnd() > 0.86 ? (rnd() > 0.5 ? 190 : 30) : 210,
        });
      }
    }
    this.neb = [];
    for (let i = 0; i < 5; i++) this.neb.push({ x: rnd(W.w * 1.4), y: rnd(W.h * 1.4), r: rnd(180, 520), h: pick([192, 205, 320, 172, 42]) });
  },
  draw(vp, camx, camy) {
    const { ctx, W } = vp;
    ctx.save();
    const par = [0.06, 0.16, 0.34];
    ctx.globalCompositeOperation = 'lighter';
    for (const nb of this.neb) {
      const x = ((nb.x - camx * 0.03) % (W.w * 1.6) + W.w * 1.6) % (W.w * 1.6) - W.w * 0.3;
      const y = ((nb.y - camy * 0.03) % (W.h * 1.6) + W.h * 1.6) % (W.h * 1.6) - W.h * 0.3;
      const g = ctx.createRadialGradient(x, y, 0, x, y, nb.r);
      g.addColorStop(0, 'hsla(' + nb.h + ',90%,60%,0.055)');
      g.addColorStop(1, 'hsla(' + nb.h + ',90%,60%,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - nb.r, y - nb.r, nb.r * 2, nb.r * 2);
    }
    for (let L = 0; L < 3; L++) {
      const k = par[L], span = 1.6;
      for (const s of this.layers[L]) {
        const x = ((s.x - camx * k) % (W.w * span) + W.w * span) % (W.w * span) - W.w * 0.3;
        const y = ((s.y - camy * k) % (W.h * span) + W.h * span) % (W.h * span) - W.h * 0.3;
        if (x < -4 || x > W.w + 4 || y < -4 || y > W.h + 4) continue;
        s.t += 0.016;
        const tw = 0.72 + 0.28 * Math.sin(s.t * 1.7 + s.x);
        ctx.fillStyle = 'hsla(' + s.hue + ',70%,' + (72 + L * 8) + '%,' + (0.22 + L * 0.24) * tw + ')';
        ctx.beginPath(); ctx.arc(x, y, s.s, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
  }
};

function drawStar(vp, st) {
  const ctx = vp.ctx;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(st.x, st.y, st.r * 0.1, st.x, st.y, st.r * 2.4);
  g.addColorStop(0, 'rgba(255,246,214,0.95)');
  g.addColorStop(0.42, 'rgba(255,196,96,0.55)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(st.x, st.y, st.r * 2.4, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff7df';
  ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawRock(vp, r) {
  const ctx = vp.ctx;
  const n = r.vx0.length;
  ctx.save();
  ctx.translate(r.x, r.y); ctx.rotate(r.a);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const X = r.vx0[i] * r.r, Y = r.vy0[i] * r.r;
    i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(-r.r * 0.4, -r.r * 0.4, r.r * 0.05, 0, 0, r.r * 1.15);
  g.addColorStop(0, 'rgba(38,58,74,0.95)');
  g.addColorStop(1, 'rgba(9,16,23,0.96)');
  ctx.fillStyle = g; ctx.fill();
  if (r.glow > 0.01) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,200,140,' + r.glow * 0.8 + ')'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(150,186,208,0.75)'; ctx.lineWidth = 1.2; ctx.stroke();
  // interior texture
  ctx.strokeStyle = 'rgba(120,150,172,0.16)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const c of r.chords) {
    ctx.moveTo(r.vx0[c[0]] * r.r, r.vy0[c[0]] * r.r);
    ctx.lineTo(r.vx0[c[1]] * r.r, r.vy0[c[1]] * r.r);
  }
  ctx.stroke();
  // damage cracks
  if (r.cracks.length) {
    ctx.strokeStyle = 'rgba(255,150,110,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const c of r.cracks) {
      const bx = r.vx0[c[0]] * r.r, by = r.vy0[c[0]] * r.r;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - Math.cos(c[2]) * c[1], by - Math.sin(c[2]) * c[1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawShip(vp, s) {
  const ctx = vp.ctx;
  const blink = s.invuln > 0 && (Math.floor(s.invuln * 12) % 2 === 0);
  ctx.save();
  ctx.translate(s.x, s.y);
  // velocity vector: the truth about where you are going
  const sp = s.speed();
  if (sp > 8 && game.state !== 'TITLE') {
    const ux = s.vx / sp, uy = s.vy / sp;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = s.retro ? 'rgba(157,255,176,0.5)' : 'rgba(255,95,162,0.42)';
    ctx.setLineDash([6, 7]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ux * (34 + sp * 0.09), uy * (34 + sp * 0.09)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = s.retro ? 'rgba(157,255,176,0.85)' : 'rgba(255,95,162,0.7)';
    ctx.beginPath();
    ctx.arc(ux * (34 + sp * 0.09), uy * (34 + sp * 0.09), 2, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.rotate(s.a);
  if (blink) ctx.globalAlpha = 0.45;

  // hull
  ctx.beginPath();
  ctx.moveTo(20, 0); ctx.lineTo(2, -13); ctx.lineTo(-13, -16); ctx.lineTo(-9, -6);
  ctx.lineTo(-15, 0); ctx.lineTo(-9, 6); ctx.lineTo(-13, 16); ctx.lineTo(2, 13);
  ctx.closePath();
  const hg = ctx.createLinearGradient(0, -16, 0, 16);
  hg.addColorStop(0, 'rgba(20,40,52,0.98)'); hg.addColorStop(0.5, 'rgba(9,17,25,0.98)');
  hg.addColorStop(1, 'rgba(20,40,52,0.98)');
  ctx.fillStyle = hg; ctx.fill();
  const hot = s.flash > 0 ? s.flash : 0;
  ctx.strokeStyle = 'rgba(' + (95 + hot * 160) + ',' + (242 - hot * 130) + ',255,' + (0.9) + ')';
  ctx.lineWidth = 1.6;
  ctx.shadowColor = 'rgba(95,242,255,0.85)'; ctx.shadowBlur = 12;
  ctx.stroke(); ctx.shadowBlur = 0;

  // cockpit
  ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(3, -5); ctx.lineTo(3, 5); ctx.closePath();
  ctx.fillStyle = 'rgba(120,240,255,0.7)'; ctx.fill();
  // engine bell
  ctx.strokeStyle = 'rgba(255,180,84,0.7)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-15, -4); ctx.lineTo(-15, 4); ctx.stroke();

  // exhaust plume
  if (s.throttle > 0.02) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const L = 22 + s.throttle * 34 + Math.sin(performance.now() * 0.04) * 5;
    const g2 = ctx.createLinearGradient(-15, 0, -15 - L, 0);
    g2.addColorStop(0, 'rgba(255,255,255,0.85)');
    g2.addColorStop(0.35, 'rgba(110,230,255,0.5)');
    g2.addColorStop(1, 'rgba(60,140,255,0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.moveTo(-15, -5.5); ctx.lineTo(-15 - L, 0); ctx.lineTo(-15, 5.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // shield ring
  if (s.invuln > 0) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(95,242,255,' + (0.12 + 0.1 * Math.abs(Math.sin(s.invuln * 5))) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, 30, 0, TAU); ctx.stroke();
    ctx.restore();
  }
}

function drawBullet(vp, b) {
  const { ctx, W } = vp;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // streak from momentum, wrapped-safe
  let dx = wrapDelta(b.x - b.px, W.w), dy = wrapDelta(b.y - b.py, W.h);
  const g = ctx.createLinearGradient(b.x - dx * 3, b.y - dy * 3, b.x, b.y);
  g.addColorStop(0, 'rgba(95,242,255,0)'); g.addColorStop(1, 'rgba(220,255,255,0.95)');
  ctx.strokeStyle = g; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(b.x - dx * 3, b.y - dy * 3); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.fillStyle = '#eafcff';
  ctx.beginPath(); ctx.arc(b.x, b.y, 1.8, 0, TAU); ctx.fill();
  ctx.restore();
}

function render(vp, now) {
  const { ctx, W } = vp;
  /* Shake and flash are ARENA decoration: screen furniture for the arcade
     field. In SYSTEM mode the camera is the view, so neither touches the
     frame — the values still decay in step(), render just declines to
     spend them. (0b prompt, rule 5.)                                     */
  const arena = game.mode !== 'SYSTEM';
  const sh = arena ? game.shake : 0;
  const ox = sh > 0.1 ? rnd(-sh, sh) * 0.5 : 0, oy = sh > 0.1 ? rnd(-sh, sh) * 0.5 : 0;

  // background: screen-space, under the plain dpr transform
  ctx.setTransform(W.dpr, 0, 0, W.dpr, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, 0, W.h);
  bg.addColorStop(0, '#050a12'); bg.addColorStop(0.55, '#04070c'); bg.addColorStop(1, '#070510');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W.w, W.h);

  /* Parallax origin: ARENA follows the hull (pre-0b), SYSTEM follows the
     look-at point, so the stars drift with the pan.                       */
  const lookX = arena ? (world.ship ? world.ship.x : W.w / 2) : camera.pan.x;
  const lookY = arena ? (world.ship ? world.ship.y : W.h / 2) : camera.pan.y;
  stars.draw(vp, lookX, lookY);

  /* World pass: one composed CTM, dpr · scale · pan (camera.apply). ARENA
     pins scale=1, pan=centre — the CTM reduces to setTransform(dpr,…),
     which is what render hardcoded pre-0b: zero pixel change.            */
  cameraApply(ctx);
  ctx.save();
  ctx.translate(ox, oy);

  // grid of faint ticks: a lab bench feel, wraps with the world. Bounded
  // by the visible world rect so a zoomed-out view stays covered; under
  // the ARENA identity camera the bounds are 0…W and pixels are unchanged.
  ctx.strokeStyle = 'rgba(95,242,255,0.045)'; ctx.lineWidth = 1;
  const tl = screenToWorld(0, 0), br = screenToWorld(W.w, W.h);
  const step = 120;
  ctx.beginPath();
  for (let x = Math.ceil(tl.x / step) * step; x < br.x; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, W.h); }
  for (let y = Math.ceil(tl.y / step) * step; y < br.y; y += step) { ctx.moveTo(0, y); ctx.lineTo(W.w, y); }
  ctx.stroke();

  /* World border: the periodic seam. It is a property of the torus, so
     SYSTEM (open chart, DESIGN §3.1) must not draw a wall that physics
     does not have; ARENA pixels are unchanged.                          */
  if (arena) {
    ctx.strokeStyle = 'rgba(95,242,255,0.14)'; ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, W.w - 1, W.h - 1);
  }

  // smoke (behind)
  ctx.save();
  for (const p of particles) if (!p.additive) {
    const t = p.life / p.max;
    ctx.globalAlpha = t * 0.5;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (2.4 - t * 1.2), 0, TAU); ctx.fill();
  }
  ctx.restore();

  // primary: the SYSTEM-mode star (band 12b). ARENA world.star is null —
  // the classic frame never executes a line of this branch.
  if (world.star) drawStar(vp, world.star);

  // rocks
  for (const r of world.rocks) drawRock(vp, r);

  // ship
  if (world.ship) drawShip(vp, world.ship);

  // bullets
  for (const b of world.bullets) drawBullet(vp, b);

  /* SYSTEM chart overlay (Phase 3): the patched-conics view. The two
     boundary rings (charted 20 km, lost 40 km — DESIGN §3.4, "rings,
     not walls": they carry information and consequences, never a
     normal force); the osculating ellipses of every planet-mass body —
     DERIVED live from the state, never stored, which is what makes them
     honest under warp and close encounters; and the hull's short-
     horizon prediction arc (DESIGN §6.1: forward integration with the
     SAME softened field, so the arc agrees with the sim by
     construction). All of it reads; none of it writes (ARCH §4 #3).   */
  if (!arena && world.star && game.state !== 'TITLE') {
    const st = world.star;
    ctx.save();
    ctx.strokeStyle = 'rgba(95,242,255,0.10)'; ctx.lineWidth = 1.5 / camera.scale;
    ctx.setLineDash([14 / camera.scale, 10 / camera.scale]);
    ctx.beginPath(); ctx.arc(st.x, st.y, CFG.GEN_CHART_R, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,95,162,0.08)';
    ctx.beginPath(); ctx.arc(st.x, st.y, CFG.GEN_LOST_R, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    /* Ellipses: one per planet-mass body (elements() derives a, e, ω
       from the live state — patched conics, the §3.2 rails tier made
       visible as geometry).                                           */
    const els = elements(world.star ? [world.star, ...world.rocks] : world.rocks,
      game.mode, CFG.PREDICT_MIN_M);
    for (const el of els) {
      const k = el.body.kind === 'planet' ? 'rgba(95,242,255,0.20)'
        : el.body.kind === 'trojan' ? 'rgba(157,255,176,0.16)'
        : 'rgba(109,135,148,0.14)';
      ctx.strokeStyle = k; ctx.lineWidth = 1.2 / camera.scale;
      ctx.beginPath();
      ctx.ellipse(el.center.x, el.center.y, el.a, el.bSem, el.argp, 0, TAU);
      ctx.stroke();
    }
    /* Prediction arc: the hull's next two minutes under the shipped
       field alone — the same kernel, so what you see is what Newton
       does unless you burn or someone hits you.                      */
    if (world.ship && !world.ship.dead && game.state === 'PLAY') {
      const gcfg = gravityConfig(game.mode);
      const src = [world.star];
      for (const r of world.rocks) if (r.m >= CFG.PREDICT_MIN_M && !r.dead) src.push(r);
      const pts = predictArc(world.ship, src, gcfg.G, CFG.PREDICT_SEC, CFG.PREDICT_DT);
      ctx.strokeStyle = 'rgba(255,180,84,0.35)'; ctx.lineWidth = 1.4 / camera.scale;
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.stroke();
    }
    ctx.restore();
  }

  // sparks & debris chunks
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const s of sparks) {
    const t = s.life / s.max;
    ctx.strokeStyle = s.color; ctx.globalAlpha = t; ctx.lineWidth = 1.4 * t + 0.4;
    const half = s.len * t * 0.5;
    ctx.beginPath();
    ctx.moveTo(s.x - Math.cos(s.a) * half, s.y - Math.sin(s.a) * half);
    ctx.lineTo(s.x + Math.cos(s.a) * half, s.y + Math.sin(s.a) * half);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // additive particles
  for (const p of particles) if (p.additive) {
    const t = p.life / p.max;
    ctx.globalAlpha = t * t;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + t * 0.8), 0, TAU); ctx.fill();
  }
  // rings
  for (const r of rings) {
    const t = 1 - r.life / r.max;
    ctx.globalAlpha = (1 - t) * 0.9;
    ctx.strokeStyle = r.color; ctx.lineWidth = r.width * (1 - t) + 0.4;
    ctx.beginPath(); ctx.arc(r.x, r.y, lerp(r.r0, r.r1, Math.pow(t, 0.6)), 0, TAU); ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // back to screen space for overlay decoration and the HUD
  ctx.setTransform(W.dpr, 0, 0, W.dpr, 0, 0);

  // flash
  if (arena && game.flash > 0.01) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(180,230,255,' + game.flash * 0.16 + ')';
    ctx.fillRect(0, 0, W.w, W.h); ctx.restore();
  }

  drawHUD(vp, now);
}

/* @region 71:hud — drawHUD — instrument readouts in real units */
/* ------------------------------------------------------------------------- HUD */
function mono(ctx, size, weight, letter) {
  ctx.font = (weight || 600) + ' ' + size + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  if ('letterSpacing' in ctx) ctx.letterSpacing = (letter || 0) + 'px';
}
function text(ctx, str, x, y, color, size, weight, align, letter, glow) {
  mono(ctx, size, weight, letter);
  ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  ctx.fillStyle = color; ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

function drawHUD(vp, now) {
  const { ctx, W } = vp;
  const s = world.ship;
  const pad = 22;
  /* The pads own the bottom of the screen on a phone, so the readouts that
     live down there lift clear of the thumb zone.                          */
  const bot = TOUCH.on ? 112 : 0;
  const narrow = TOUCH.on || W.w < 760;

  // score
  text(ctx, String(game.score).padStart(6, '0'), pad, 44, '#eafcff', 30, 700, 'left', 3, 12);
  text(ctx, 'SCORE', pad, 62, 'rgba(109,135,148,0.9)', 10, 600, 'left', 4);

  // field + clock
  const t = game.t;
  const mm = Math.floor(t / 60), ss = (t % 60).toFixed(1).padStart(4, '0');
  text(ctx, 'FIELD ' + String(game.field).padStart(2, '0'), W.w - pad, 34, PAL.am, 14, 700, 'right', 3, 8);
  text(ctx, mm + ':' + ss, W.w - pad, 54, 'rgba(207,233,242,0.85)', 13, 600, 'right', 2);
  text(ctx, 'BODIES ' + (world.rocks.length + world.bullets.length + (s ? 1 : 0) + (world.star ? 1 : 0)) + '  ROCKS ' + world.rocks.length,
    W.w - pad, 72, 'rgba(109,135,148,0.85)', 10, 600, 'right', 2);

  if (s) {
    // hull bar
    const bw = Math.min(narrow ? 150 : 210, W.w - pad * 2), bh = 9, bx = pad, by = innerHeight - 40 - bot;
    ctx.fillStyle = 'rgba(95,242,255,0.12)';
    ctx.fillRect(bx, by, bw, bh);
    const hp = s.hull / CFG.SHIP_HULL;
    const col = hp > 0.55 ? PAL.cy : hp > 0.25 ? PAL.am : PAL.mag;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 12;
    ctx.fillRect(bx, by, bw * hp, bh); ctx.restore();
    ctx.strokeStyle = 'rgba(95,242,255,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);
    text(ctx, 'HULL INTEGRITY', bx, by - 8, 'rgba(109,135,148,0.95)', 10, 600, 'left', 3);
    text(ctx, (hp * 100).toFixed(0) + '%', bx + bw + 10, by + 9, col, 12, 700, 'left', 1);

    // telemetry readout, centred at the bottom
    const cx = W.w / 2, cy = innerHeight - (narrow ? 30 : 26) - bot;
    const sp = s.speed();
    const heading = wrapPI(s.a) * 180 / Math.PI;
    const velAng = wrapPI(Math.atan2(s.vy, s.vx)) * 180 / Math.PI;
    const sep = Math.abs(wrapPI(s.a - Math.atan2(s.vy, s.vx)) * 180 / Math.PI);
    const lines = [
      '|v| ' + sp.toFixed(1).padStart(7) + ' m/s',
      'heading ' + heading.toFixed(0).padStart(4) + '\u00b0',
      'track ' + velAng.toFixed(0).padStart(4) + '\u00b0',
      'slip ' + sep.toFixed(0).padStart(4) + '\u00b0',
      '\u03c9 ' + s.av.toFixed(2).padStart(5) + ' rad/s',
      '\u0394v ' + s.dv.toFixed(0).padStart(5) + ' m/s',
      'KE ' + fmt(s.ke()) + ' J',
    ];
    /* Narrow screen: the full readout is a line too wide for the space either
       side of the hull bar, so it wraps into two rows instead of colliding. */
    if (narrow) {
      text(ctx, lines.slice(0, 4).join('  '), cx, cy, 'rgba(157,216,230,0.75)', 10.5, 600, 'center', 0.5);
      text(ctx, lines.slice(4).join('  '), cx, cy - 15, 'rgba(157,216,230,0.55)', 10.5, 600, 'center', 0.5);
      const warn = cy - 34;
      if (s.retro) text(ctx, 'RETRO BURN', cx, warn, PAL.gr, 11, 700, 'center', 4, 10);
      else if (sep > 90 && sp > 60) text(ctx, 'COASTING \u2014 HOLD RETRO TO STOP', cx, warn, 'rgba(255,95,162,0.8)', 10, 600, 'center', 2);
    } else {
      let str = lines.join('   ');
      text(ctx, str, cx, cy, 'rgba(157,216,230,0.75)', 11, 600, 'center', 1);
      if (s.retro) text(ctx, 'RETRO BURN', cx, cy - 18, PAL.gr, 12, 700, 'center', 4, 10);
      else if (sep > 90 && sp > 60) text(ctx, 'COASTING \u2014 BURN RETRO (S) TO STOP', cx, cy - 18, 'rgba(255,95,162,0.8)', 11, 600, 'center', 3);
    }

    // hull damage vignette
    if (hp < 0.35) {
      const v = ctx.createRadialGradient(W.w / 2, W.h / 2, Math.min(W.w, W.h) * 0.35, W.w / 2, W.h / 2, Math.max(W.w, W.h) * 0.62);
      const pulse = 0.1 + 0.09 * Math.abs(Math.sin(now * 0.004));
      v.addColorStop(0, 'rgba(255,60,60,0)'); v.addColorStop(1, 'rgba(255,50,80,' + pulse * (1 - hp) * 2 + ')');
      ctx.fillStyle = v; ctx.fillRect(0, 0, W.w, W.h);
    }
  }

  /* Instrument cluster (SYSTEM only — DESIGN §6; band 44 computes, this
     band paints strings, ARCH §4 rule 3). The equivalence-principle
     readout first: 0.00 g coasting at any depth, 27.0 g on burn. It sits
     under the score block and never touches the thumb-band lift (`bot`),
     so the pixel-stability probes stay honest. ARENA never renders this
     column — the classic layout is byte-unchanged.                       */
  if (game.mode === 'SYSTEM' && s && game.state !== 'TITLE') {
    const list = [];
    if (world.star) list.push(world.star);
    list.push(s);
    for (const r of world.rocks) list.push(r);
    const ro = readouts(s, list, game.mode);
    const cx2 = pad, cy2 = 96;
    text(ctx, 'FLIGHT COMPUTER', cx2, cy2 - 14, 'rgba(95,242,255,0.7)', 9, 600, 'left', 3);
    ro.lines.forEach((ln, i) => {
      const hot = i === 0 && ro.acc.g > 0.5;              // accelerometer lit = burning
      text(ctx, ln, cx2, cy2 + i * 15, hot ? PAL.gr : 'rgba(157,216,230,0.8)', 11, 600, 'left', 0.5, hot ? 6 : 0);
    });
    /* Wallet honesty (DESIGN §5.3): the real point of no return is the Δv
       ledger, not TWR — warn when you can no longer lift off from where
       local g says you would need to.                                     */
    if (ro.orb.bound && ro.dvLeft < ro.orb.vesc)
      text(ctx, '\u0394v < v_esc \u2014 ONE-WAY TRIP', cx2, cy2 + ro.lines.length * 15 + 6, 'rgba(255,95,162,0.85)', 10, 700, 'left', 2, 8);

    /* Chart block (Phase 3): which system you are in (id = claim anchor,
       C8), the warp dial's real state (requested vs allowed — the
       suspension reason is the honest part), and the lost log counter
       (DESIGN §3.4: escapees are a consequence, not a wall).          */
    const cyy = cy2 + ro.lines.length * 15 + (ro.orb.bound && ro.dvLeft < ro.orb.vesc ? 24 : 12);
    if (game.sysName) {
      text(ctx, 'SYS ' + game.sysName + '  #' + game.sysId, cx2, cyy, 'rgba(95,242,255,0.55)', 10, 600, 'left', 2);
      if (game.sysNote) text(ctx, game.sysNote, cx2, cyy + 14, PAL.am, 9.5, 600, 'left', 1);
    }
    const wy = game.sysName ? cyy + (game.sysNote ? 28 : 14) : cyy;
    if (game.warpOn > 1 || game.warpReason) {
      text(ctx, 'WARP ' + game.warpOn + '\u00d7' + (game.warpReason ? '  \u2014 ' + game.warpReason : ''),
        cx2, wy, game.warpReason ? PAL.am : PAL.gr, 11, 700, 'left', 2, game.warpReason ? 0 : 8);
    } else if (game.warpIdx > 0) {
      text(ctx, 'WARP ' + game.warpOn + '\u00d7  \u2014 ' + (game.warpReason || 'SUSPENDED'), cx2, wy, PAL.am, 10, 600, 'left', 2);
    }
    if (world.lost.length) text(ctx, 'LOST ' + world.lost.length + ' \u2014 see log', cx2, wy + 15, 'rgba(109,135,148,0.9)', 10, 600, 'left', 2);
  }

  /* Off-chart warning (SYSTEM): inside the 20 km ring nothing happens
     except information — this line, and the dashed ring you can see.  */
  if (game.mode === 'SYSTEM' && game.offChart && world.ship && game.state === 'PLAY') {
    text(ctx, '\u25c7 OFF CHART \u2014 ' + (Math.hypot(world.ship.x, world.ship.y) / 1000).toFixed(1) + ' km \u00b7 HOME ' +
      (game.chartHeading * 180 / Math.PI).toFixed(0) + '\u00b0', W.w / 2, 86,
      'rgba(255,180,84,0.9)', 14, 700, 'center', 3, 10);
  }

  // telemetry: the physics nerds' joy
  if (game.telemetry && game.state !== 'TITLE') {
    const rows = [];
    const bodies = [];
    if (world.star) bodies.push(world.star);   // the primary outranks everything
    if (world.ship) bodies.push(world.ship);   // on the mass board
    for (const r of world.rocks) bodies.push(r);
    for (const b of world.bullets) bodies.push(b);
    bodies.sort((a, b) => b.m - a.m);
    let totalKE = 0;
    for (const b of bodies) totalKE += b.ke();
    rows.push('p = ' + fmt(Math.abs(bodies.reduce((acc, b) => acc + b.m * b.vx, 0))) + ' kg\u00b7m/s   \u03a3KE = ' + fmt(totalKE) + ' J');
    for (let i = 0; i < Math.min(5, bodies.length); i++) {
      const b = bodies[i];
      const tag = b.kind === 'rock' ? 'ROCK' + b.tier : b.kind === 'star' ? 'PRIMARY' : b.kind.toUpperCase();
      rows.push('#' + String(b.id % 1000).padStart(3, '0') + ' ' + tag.padEnd(6) +
        ' m ' + fmt(b.m).padStart(8) + '  v ' + b.speed().toFixed(0).padStart(4) +
        '  \u03c9 ' + b.av.toFixed(2).padStart(6));
    }
    const x = W.w - pad, y = 100;
    rows.forEach((r, i) => text(ctx, r, x, y + i * 15, i === 0 ? 'rgba(95,242,255,0.8)' : 'rgba(109,135,148,0.8)', 10.5, 600, 'right', 0.5));
  }

  // banner
  if (game.banner > 0) {
    const a = clamp(game.banner * 1.6, 0, 1);
    ctx.save(); ctx.globalAlpha = a;
    text(ctx, game.bannerText, W.w / 2, W.h * 0.36, '#eafcff', Math.min(46, W.w * 0.05), 700, 'center', 8, 22);
    ctx.restore();
    ctx.strokeStyle = 'rgba(95,242,255,' + a * 0.5 + ')'; ctx.lineWidth = 1;
    const bw2 = Math.min(520, W.w * 0.6);
    ctx.beginPath();
    ctx.moveTo(W.w / 2 - bw2 / 2, W.h * 0.36 + 16); ctx.lineTo(W.w / 2 + bw2 / 2, W.h * 0.36 + 16);
    ctx.stroke();
  }

  if (game.state === 'PAUSE') {
    ctx.fillStyle = 'rgba(2,6,10,0.55)'; ctx.fillRect(0, 0, W.w, W.h);
  }
}

export { resize, stars, render, drawHUD };
