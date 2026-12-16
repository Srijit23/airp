import { MAX_SPEED } from './physics.js';

// Original synthesized mono effects. The loop has 125 ms of cyclic padding
// at both ends so the Vorbis encoder's start and end stay outside playback.
export class CarAudio {
  constructor() {
    this.events = new AbortController();
    const { signal } = this.events;
    const wake = () => {
      if (document.hidden || !window.AudioContext) return;
      if (!this.ctx) this.init().catch(() => this.dispose());
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    };
    const pause = () => this.ctx?.suspend().catch(() => {});
    window.addEventListener('keydown', wake, { signal });
    window.addEventListener('pointerdown', wake, { signal });
    window.addEventListener('blur', pause, { signal });
    const resume = () => {
      if (this.ctx) wake();
    };
    window.addEventListener('focus', resume, { signal });
    document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()), {
      signal,
    });
  }

  async init() {
    const ctx = (this.ctx = new AudioContext());
    const load = async (name) => {
      const response = await fetch(import.meta.env.BASE_URL + 'assets/audio/' + name + '.ogg', {
        signal: this.events.signal,
      });
      if (!response.ok) throw Error(name);
      return ctx.decodeAudioData(await response.arrayBuffer());
    };
    const [motor, crash] = await Promise.all([load('engine'), load('impact')]);
    if (this.events.signal.aborted) return;
    this.crash = crash;
    const engine = (this.engine = ctx.createBufferSource());
    engine.buffer = motor;
    engine.loop = true;
    engine.loopStart = 0.125;
    engine.loopEnd = 2.125;
    this.volume = ctx.createGain();
    this.volume.gain.value = 0;
    this.tone = ctx.createBiquadFilter();
    this.tone.Q.value = 0;
    engine.connect(this.tone).connect(this.volume).connect(ctx.destination);
    engine.start(0, engine.loopStart);
  }

  update(s, active) {
    if (!this.engine) return;
    const t = this.ctx.currentTime;
    const speed = Math.abs(s.speed);
    const load = Math.abs(s.throttle);
    // Estimate engine revs from road speed and engine load. Lift-off lowers
    // revs and closes the filter even before the car loses much speed.
    const revs = Math.sqrt(speed / MAX_SPEED);
    const rate = 0.48 + 1.76 * revs + 0.48 * load - 0.18 * s.pressure;
    const level = active
      ? Math.min(1, speed * 2) * (0.14 + 0.15 * revs + 0.2 * load - 0.05 * s.pressure)
      : 0;
    if (this.level !== level) {
      this.volume.gain.setTargetAtTime(level, t, 0.055);
      this.level = level;
    }
    if (this.rate !== rate) {
      this.engine.playbackRate.setTargetAtTime(rate, t, 0.11);
      this.tone.frequency.setTargetAtTime(720 + 1200 * revs + 3500 * load - 320 * s.pressure, t, 0.08);
      this.rate = rate;
    }
    if (!active) this.hit?.stop();
  }

  impact(speed) {
    if (!this.crash || speed < 0.6 || this.hit || this.ctx.currentTime < this.nextHit) return;
    const ctx = this.ctx;
    this.nextHit = ctx.currentTime + 0.45;
    const source = (this.hit = ctx.createBufferSource());
    source.buffer = this.crash;
    const level = ctx.createGain();
    level.gain.value = Math.min(0.95, 0.035 + speed * 0.036);
    source.connect(level).connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      this.hit = null;
    };
    source.start();
  }

  dispose() {
    this.events.abort();
    this.engine?.stop();
    this.hit?.stop();
    this.ctx?.close().catch(() => {});
    this.ctx = this.engine = this.crash = this.hit = null;
  }
}
