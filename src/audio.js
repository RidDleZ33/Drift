/* DRIFT band 80 — synthesised sfx, no assets. Reads game.muted and the
   seeded rnd (playback-rate jitter) inside method bodies only. The white
   noise buffer stays Math.random by design — audio dither, not sim state. */
import { rnd } from './cfg.js';
import { game } from './state.js';
/* @region 80:audio — sfx — synthesised, no assets */
/* ==========================================================================
   AUDIO — synthesised, no assets. Noise bed for the engine, blips for shots.
   ========================================================================== */
const sfx = {
  ctx: null, master: null, noise: null, thrustGain: null, ready: false,
  unlock() {
    if (this.ready || !window.AudioContext && !window.webkitAudioContext) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = game.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);
      // white noise source
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      // Math.random by design: audio dither, not simulation state. Routing
      // ~96k samples through the seeded stream would waste it for zero replay value.
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      // looping engine bed
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 210; bp.Q.value = 1.4;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(bp).connect(g).connect(this.master);
      src.start();
      this.thrustGain = g;
      this.ready = true;
    } catch (e) { /* audio is optional */ }
  },
  thrust(v) {
    if (!this.ready) return;
    this.thrustGain.gain.setTargetAtTime(v * 0.22, this.ctx.currentTime, 0.05);
  },
  burst(dur, f0, f1, gain, type) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise;
    s.playbackRate.value = rnd(0.85, 1.15);
    const f = c.createBiquadFilter(); f.type = type || 'bandpass';
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    f.Q.value = 1.1;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t); s.stop(t + dur + 0.02);
  },
  tone(f0, f1, dur, gain, type) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  },
  shoot() { this.tone(1150, 240, 0.09, 0.10, 'square'); this.burst(0.07, 4200, 900, 0.07, 'highpass'); },
  impact(p, kind) {
    if (p < 0.06) return;
    const f = kind === 'rock' ? 1400 : kind === 'hull' ? 700 : 2600;
    this.burst(0.06 + p * 0.12, f, f * 0.18, 0.03 + p * 0.09);
    this.tone(90 + p * 60, 40, 0.12, p * 0.05, 'sine');
  },
  boom(tier) {
    this.burst(0.4 + tier * 0.22, 1800 - tier * 400, 90, 0.12 + tier * 0.05);
    this.tone(160 + tier * 30, 35, 0.5 + tier * 0.15, 0.12 + tier * 0.04, 'sawtooth');
    this.tone(1200, 300, 0.14, 0.05, 'triangle');
  },
  spin() {
    if (!this.ready) return;
    [523, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, f * 1.01, 0.22, 0.06, 'triangle'), i * 90));
  },
  alarm() {
    if (!this.ready) return;
    [0, 260, 520].forEach((d, i) => setTimeout(() => this.tone(440 - i * 60, 180, 0.3, 0.09, 'square'), d));
  },
};

export { sfx };
