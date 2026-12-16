// Drop excess wall time on a long stall, retaining only the interpolation phase.
export class FixedClock {
  step = 1 / 60;
  remainder = 0;
  reset() {
    this.remainder = 0;
  }
  tick(dt, advance) {
    if (Number.isFinite(dt) && dt > 0) this.remainder += Math.min(6 * this.step, dt);
    const count = Math.floor((this.remainder + 1e-10) / this.step);
    this.remainder = Math.max(0, this.remainder - count * this.step);
    for (let i = 0; i < count; i++) advance(this.step);
    return this.remainder / this.step;
  }
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const turn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
