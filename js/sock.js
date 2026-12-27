// The windsock itself: how it moves, and its shape.
//
// The sock is a string of short pieces, each pointing in some direction. The
// wind fills it stripe by stripe (3 knots each). A filled piece is pushed out
// level, an empty one hangs down. Each piece is on a spring, tied to its
// neighbors, so gusts snap down the sock and it sways as it settles.

import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Vector3 } from '../vendor/three.min.js';

export const STRIPES = 5;
export const KNOTS_PER_STRIPE = 3;

const N = 44; // pieces along the sock
const M = 40; // points around it
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Windsock {
  height = 5.2; // of the pole
  length = 3.6;
  mouth = 0.46; // radius
  tail = 0.2;
  arm = 0.62; // pole to the mouth
  cage = 2; // pieces held rigid by the frame
  rows = N;

  yaw = 0; // compass direction the sock points, radians
  spin = 0;
  air = 0; // knots of wind the fabric has caught up with
  time = 0;

  constructor() {
    this.piece = this.length / N;
    this.fill = new Float32Array(N + 1);
    this.dir = Array.from({ length: N }, () => new Vector3(0, -1, 0));
    this.vel = Array.from({ length: N }, () => new Vector3());
    this.at = Array.from({ length: N + 1 }, () => new Vector3());
    this.#build();
  }

  boom(out = new Vector3()) {
    return out.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** Jump straight to the settled pose for this wind. */
  settle(knots, from) {
    this.yaw = ((from + 180) * Math.PI) / 180;
    this.spin = 0;
    this.air = knots;
    for (let i = 0; i < 240; i++) this.step(1 / 60, knots, from);
  }

  step(dt, knots, from) {
    if (dt <= 0) return;
    this.time += dt;
    const V = knots;

    // Swivel: turns like a weather vane, and stays put when the air is still.
    const push = Math.min(30, 0.10 * V * V);
    this.spin += push * Math.sin(wrap(((from + 180) * Math.PI) / 180 - this.yaw)) * dt;
    this.spin *= Math.exp(-(1.4 + 0.16 * V) * dt);
    this.yaw = wrap(this.yaw + this.spin * dt);

    // Fabric fills fast and empties slowly.
    this.air += (V - this.air) * (1 - Math.exp(-dt / (V > this.air ? 0.28 : 1.1)));
    for (let i = 0; i <= N; i++) {
      const stripe = (i / N) * STRIPES;
      this.fill[i] = smooth((this.air / KNOTS_PER_STRIPE - stripe + 0.75) / 1.25) * smooth(this.air / 2);
    }

    const steps = Math.ceil(dt / 0.009);
    for (let s = 0; s < steps; s++) this.#swing(dt / steps, V, from, (s + 1) / steps);
    this.#shape();
  }

  #boomDir = new Vector3();
  #windDir = new Vector3();
  #want = new Vector3();
  #acc = Array.from({ length: N }, () => new Vector3());

  #swing(h, V, from) {
    const { dir, vel, fill } = this;
    const acc = this.#acc;
    const boom = this.boom(this.#boomDir);
    const to = ((from + 180) * Math.PI) / 180;
    const steer = smooth(V / 4);
    const wind = this.#windDir.set(Math.sin(to), 0, -Math.cos(to)).lerp(boom, 1 - steer * 0.8).normalize();
    const sag = 0.05 + 0.2 * Math.exp(-this.air / 7);
    const t = this.time;
    const lively = smooth(V / 5);
    const rate = 4 + V * 0.42;

    for (let i = 0; i < N; i++) {
      if (i < this.cage) {
        dir[i].copy(boom);
        vel[i].set(0, 0, 0);
        continue;
      }
      const s = i / N;
      const f = fill[i];
      // hanging fabric still trails a little downwind
      const angle = f * -sag + (1 - f) * -(1.5 - 0.5 * smooth(this.air / 9));
      const want = this.#want.copy(boom).lerp(wind, s).normalize().multiplyScalar(Math.cos(angle));
      want.y = Math.sin(angle);

      const k = 14 + f * (30 + V * 5);
      const damp = 2 * (0.24 + 0.1 * f) * Math.sqrt(k);
      const before = dir[i - 1];
      const after = dir[Math.min(N - 1, i + 1)];
      const d = dir[i];
      const v = vel[i];
      const tie = 190;
      const wave = t * rate - s * 9;
      const amp = (0.6 + 26 * lively * (1.25 - 0.75 * f) + V * 0.35) * (0.12 + s * s);
      const side = amp * (Math.sin(wave) + 0.5 * Math.sin(wave * 1.71 + 2));
      const lift = amp * 0.6 * (Math.sin(wave * 0.83 + 1) + 0.6 * Math.sin(wave * 2.1));
      acc[i].set(
        k * (want.x - d.x) + tie * (before.x - 2 * d.x + after.x) - damp * v.x - boom.z * side,
        k * (want.y - d.y) + tie * (before.y - 2 * d.y + after.y) - damp * v.y + lift,
        k * (want.z - d.z) + tie * (before.z - 2 * d.z + after.z) - damp * v.z + boom.x * side,
      );
    }
    for (let i = this.cage; i < N; i++) {
      vel[i].addScaledVector(acc[i], h);
      dir[i].addScaledVector(vel[i], h).normalize();
    }
  }

  #build() {
    const cols = M + 1;
    const g = (this.geometry = new BufferGeometry());
    this.pos = new Float32Array((N + 1) * cols * 3);
    const uv = new Float32Array((N + 1) * cols * 2);
    const index = [];
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= M; j++) {
        const k = (i * cols + j) * 2;
        uv[k] = j / M;
        uv[k + 1] = i / N;
        if (i < N && j < M) {
          const a = i * cols + j;
          index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        }
      }
    }
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(index);
    this.#shape();
  }

  #t = new Vector3();
  #n = new Vector3();
  #b = new Vector3();

  #shape() {
    const { at, dir, pos } = this;
    const boom = this.boom(this.#boomDir);
    at[0].set(0, this.height, 0).addScaledVector(boom, this.arm);
    for (let i = 0; i < N; i++) at[i + 1].copy(at[i]).addScaledVector(dir[i], this.piece);

    const [t, n, b] = [this.#t, this.#n, this.#b];
    const time = this.time;
    const rate = 5 + this.air * 0.55;
    const busy = 0.25 + 0.75 * smooth(this.air / 6);
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      t.copy(dir[Math.max(0, i - 1)]).add(dir[Math.min(N - 1, i)]).normalize();
      if (i === 0) n.set(0, 1, 0);
      n.addScaledVector(t, -n.dot(t)).normalize();
      b.crossVectors(t, n);

      // Near the frame the fabric is held open whatever the wind does.
      const held = smooth(1 - (i - this.cage) / 9);
      const full = Math.max(this.fill[i], held);
      const limp = 1 - full;
      const r = this.mouth + (this.tail - this.mouth) * s;
      const thin = 0.4 + 0.6 * full; // an empty tube flattens but keeps its girth
      const wide = Math.sqrt(2 - thin * thin);
      const free = smooth((i - this.cage) / 8);
      const pleat = 0.2 * limp * free;
      const flap = (0.018 + Math.min(0.05, this.air * 0.0022)) * (0.3 + 1.6 * s * s) * busy * free;
      const loose = 0.075 * busy * limp * free;

      for (let j = 0; j <= M; j++) {
        const a = ((j % M) / M) * TAU;
        const wave =
          1 +
          pleat * Math.sin(5 * a + 1.2 + s * 2.6 + 0.35 * Math.sin(time * 0.9)) +
          flap * Math.sin(3 * a - time * rate * 1.6 + s * 21) +
          flap * 0.7 * Math.sin(2 * a + time * rate * 1.15 - s * 15) +
          loose * Math.sin(4 * a - time * rate * 0.8 + s * 13);
        const x = Math.cos(a) * r * wide * wave;
        const y = Math.sin(a) * r * thin * wave;
        const k = (i * (M + 1) + j) * 3;
        pos[k] = at[i].x + b.x * x + n.x * y;
        pos[k + 1] = at[i].y + b.y * x + n.y * y;
        pos[k + 2] = at[i].z + b.z * x + n.z * y;
      }
    }
    const g = this.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
    // the first and last column are the same line of fabric
    const nor = g.attributes.normal.array;
    for (let i = 0; i <= N; i++) {
      const p = i * (M + 1) * 3;
      const q = p + M * 3;
      for (let k = 0; k < 3; k++) nor[p + k] = nor[q + k] = (nor[p + k] + nor[q + k]) / 2;
    }
  }
}
