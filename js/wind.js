// Turns the reported wind (steady speed, gust speed, direction) into a moving
// wind: slow drift, small turbulence, and gusts that build, hold and fade.

export const norm = (d) => ((d % 360) + 360) % 360;
/** Signed smallest turn from b to a, -180..180. */
export const angleDiff = (a, b) => norm(a - b + 180) - 180;

const rand = (a, b) => a + Math.random() * (b - a);
const ease = (x) => x * x * (3 - 2 * x);
const drift = (t, s) =>
  0.5 * Math.sin(t * 0.71 + s) + 0.3 * Math.sin(t * 1.63 + s * 2.3) + 0.2 * Math.sin(t * 3.1 + s * 4.1);

export class WindSim {
  constructor() {
    this.t = Math.random() * 100;
    this.mean = 0;
    this.gust = 0;
    this.from = 0;
    this.target = { speed: 0, gust: 0, from: 0 };
    this.phase = 'lull';
    this.clock = 0;
    this.lull = rand(2, 5);
    this.level = 0; // 0..1 through a gust
    this.peak = 0;
    this.veer = 0;
    this.speed = 0;
    this.dir = 0;
    this.onGust = null; // (strength 0..1, build time in seconds)
  }

  /** speeds in knots, from in degrees true */
  set({ speed, gust, from }, now = false) {
    this.target = { speed, gust: Math.max(gust ?? speed, speed), from };
    if (now) {
      this.mean = speed;
      this.gust = this.target.gust;
      this.from = from;
    }
  }

  /** Start a gust right away (used when testing). */
  puff() {
    this.phase = 'lull';
    this.lull = 0;
    this.clock = 1;
  }

  update(dt) {
    this.t += dt;
    const k = 1 - Math.exp(-dt / 2.5);
    this.mean += (this.target.speed - this.mean) * k;
    this.gust += (this.target.gust - this.gust) * k;
    this.from = norm(this.from + angleDiff(this.target.from, this.from) * k);

    const spread = Math.max(0, this.gust - this.mean);
    this.#gustCycle(dt, spread);

    // Between gusts the wind sits a little under the reported average.
    const wander = drift(this.t, 1.3) * (0.07 + Math.min(0.12, spread / 80));
    this.speed = Math.max(0, this.mean * (1 + wander) + this.level * this.peak);
    const swing = Math.min(14, 4 + spread * 0.8) * drift(this.t * 0.55, 7.1);
    this.dir = norm(this.from + swing + this.level * this.veer);
  }

  #gustCycle(dt, spread) {
    this.clock += dt;
    const c = this.clock;
    const next = (phase) => {
      this.phase = phase;
      this.clock = 0;
    };
    if (this.phase === 'lull') {
      this.level = 0;
      if (c < this.lull) return;
      if (spread < 2) return void (this.lull = c + rand(3, 6));
      this.build = rand(0.5, 1.1);
      this.hold = rand(0.8, 2.4);
      this.fade = rand(1.8, 3.6);
      this.peak = spread * rand(0.65, 1.05);
      this.veer = rand(-9, 9);
      next('build');
      this.onGust?.(Math.min(1, this.peak / 14), this.build);
    } else if (this.phase === 'build') {
      this.level = ease(Math.min(1, c / this.build));
      if (c >= this.build) next('hold');
    } else if (this.phase === 'hold') {
      this.level = 1 - 0.12 * Math.sin(c * 5) ** 2;
      if (c >= this.hold) {
        this.from0 = this.level;
        next('fade');
      }
    } else {
      this.level = this.from0 * (1 - ease(Math.min(1, c / this.fade)));
      if (c >= this.fade) {
        next('lull');
        this.lull = rand(4, 13) / (0.7 + Math.min(1.3, spread / Math.max(4, this.mean)));
      }
    }
  }
}
