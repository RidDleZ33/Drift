/* DRIFT band 05 — camera: the world → screen transform for SYSTEM-mode free
   look. The render path (band 70+) READS it, the input section (band 41) and
   boot WRITE it, the simulation (10–60) must never know this file exists —
   DESIGN §2: scale/pan "touch nothing but draw calls", which is what keeps
   the replay hashes camera-proof.
   Band 05 rather than 70 so view.js can read it without a backward edge
   (ARCH §3). ARENA uses reset() — the identity transform, pixel-for-pixel
   the pre-0b render (see apply()). */
import { W, CFG, clamp } from './cfg.js';

/* @region 05:camera — pan (world coords at screen centre) + scale — render-path only */
/* ==========================================================================
   CAMERA — a render-path transform, never a physics actor
   ========================================================================== */
const camera = { pan: { x: 0, y: 0 }, scale: 1 };

/* ARENA follow state: identity. With pan at the screen centre and scale 1
   the transform below composes to exactly setTransform(dpr,0,0,dpr,0,0) —
   what render() hardcoded before 0b. That is the pixel-unchanged promise,
   and updateCameraInput() re-asserts it every ARENA frame.               */
function reset() {
  camera.scale = 1;
  camera.pan.x = W.w * 0.5;
  camera.pan.y = W.h * 0.5;
}

/* world metres → CSS px */
function worldToScreen(x, y) {
  const s = camera.scale;
  return { x: (x - camera.pan.x) * s + W.w * 0.5, y: (y - camera.pan.y) * s + W.h * 0.5 };
}
/* CSS px → world metres */
function screenToWorld(sx, sy) {
  const s = camera.scale;
  return { x: (sx - W.w * 0.5) / s + camera.pan.x, y: (sy - W.h * 0.5) / s + camera.pan.y };
}

/* Compose dpr · scale · pan into one CTM for the world-space pass.       */
function apply(ctx) {
  const s = camera.scale, d = W.dpr;
  ctx.setTransform(d * s, 0, 0, d * s,
    d * (W.w * 0.5 - camera.pan.x * s),
    d * (W.h * 0.5 - camera.pan.y * s));
}

/* Zoom keeping the world point under the cursor fixed — zoom is the
   exploration mechanic (DESIGN §2), so the cursor is the anchor.         */
function zoomAt(sx, sy, factor) {
  const before = screenToWorld(sx, sy);
  camera.scale = clamp(camera.scale * factor, CFG.ZOOM_MIN, CFG.ZOOM_MAX);
  const after = screenToWorld(sx, sy);
  camera.pan.x += before.x - after.x;
  camera.pan.y += before.y - after.y;
}

/* Middle-button drag: grab the world and carry it. Screen-space delta,
   converted to pan units through the current scale.                      */
function panBy(dpx, dpy) {
  camera.pan.x -= dpx / camera.scale;
  camera.pan.y -= dpy / camera.scale;
}

/* Edge pan: the deeper the cursor into the edge band, the faster the
   world slides. The pointer struct arrives from band 41 (input owns the
   DOM; band 05 must not add listeners of its own).                        */
function edgePanRate(ptr) {
  if (!ptr || !ptr.inside) return { x: 0, y: 0 };
  const e = CFG.EDGE_PX;
  let ex = 0, ey = 0;
  if (ptr.x < e) ex = -(1 - ptr.x / e);
  else if (ptr.x > W.w - e) ex = 1 - (W.w - ptr.x) / e;
  if (ptr.y < e) ey = -(1 - ptr.y / e);
  else if (ptr.y > W.h - e) ey = 1 - (W.h - ptr.y) / e;
  return { x: ex, y: ey };
}

/* The one per-frame camera update the loop calls: edge pan at the current
   pointer rate, middle-button drag at the pointer's last-frame delta.
   Input owns the pointer bookkeeping; camera owns the transform math.   */
function update(dt, input) {
  const r = edgePanRate(input);
  if (r.x || r.y) {
    const v = CFG.EDGE_SPEED * dt / camera.scale;
    camera.pan.x += r.x * v;
    camera.pan.y += r.y * v;
  }
  if (input.dragX || input.dragY) panBy(input.dragX, input.dragY);
}

export { camera, reset, worldToScreen, screenToWorld, apply, zoomAt, panBy, edgePanRate, update };
