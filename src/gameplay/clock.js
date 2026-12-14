// Limit catch-up after tab suspension. Interpolate between consecutive simulation poses.
export class FixedClock {
  step = 1 / 60;
  remainder = 0;
  tick(dt, advance) {
    this.remainder += Math.min(0.1, Math.max(0, dt));
    while (this.remainder + 1e-10 >= this.step) {
      advance(this.step);
      this.remainder -= this.step;
    }
    return Math.max(0, this.remainder / this.step);
  }
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const turn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
