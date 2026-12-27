// Which way the phone is looking, as a true-north heading.
//
// Two things need care on iPhone:
// 1. Safari's webkitCompassHeading is measured from MAGNETIC north, but wind
//    directions are from TRUE north. In the US the two differ by up to about
//    15 degrees, so we add the local difference (declination) back in.
// 2. That compass value describes the TOP EDGE of the phone, which becomes
//    meaningless when you hold the phone up to look at the horizon. So we use
//    the gyroscope angles for the look direction (steady at any tilt) and only
//    use the compass to line the gyroscope up with north.

import { norm, angleDiff } from './wind.js';
import { declination } from '../vendor/declination.js';

const R = Math.PI / 180;

/** Yaw of the look direction and of the phone's top edge, in gyro space. */
export function lookYaw(alpha, beta, gamma, screenAngle = 0) {
  const [a, b, g] = [alpha * R, beta * R, gamma * R];
  const [cA, sA, cB, sB, cG, sG] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
  // device axes in world space (x east, y north, z up), W3C Z-X'-Y'' order
  const xAxis = [cA * cG - sA * sB * sG, sA * cG + cA * sB * sG];
  const yAxis = [-sA * cB, cA * cB];
  const zAxis = [cA * sG + sA * sB * cG, sA * sG - cA * sB * cG];
  // "up" on the screen, allowing for landscape
  const s = screenAngle * R;
  const up = [yAxis[0] * Math.cos(s) + xAxis[0] * Math.sin(s), yAxis[1] * Math.cos(s) + xAxis[1] * Math.sin(s)];
  // flat phone: looking along the top edge. Upright: looking out of the back.
  const look = [up[0] - zAxis[0], up[1] - zAxis[1]];
  const yaw = (v) => norm(Math.atan2(v[0], v[1]) / R);
  return { look: yaw(look), top: yaw(yAxis), topFlat: Math.hypot(...yAxis) };
}

export class Compass {
  heading = 0;
  active = false;
  #offset = null;
  #rough = false;
  #decl = 0;
  #on = (e) => this.#read(e);

  static get available() {
    return typeof DeviceOrientationEvent !== 'undefined';
  }

  /** Must be called directly from a tap. Resolves true when allowed. */
  async start() {
    if (!Compass.available) return false;
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') return false;
    }
    addEventListener('deviceorientation', this.#on);
    addEventListener('deviceorientationabsolute', this.#on);
    return true;
  }

  setPlace(lat, lon) {
    const d = declination(lat, lon);
    this.#decl = Number.isFinite(d) ? d : 0;
  }

  #read(e) {
    if (e.alpha == null || e.beta == null) return;
    const y = lookYaw(e.alpha, e.beta, e.gamma ?? 0, screen.orientation?.angle ?? 0);
    if (typeof e.webkitCompassHeading === 'number') {
      if (e.webkitCompassHeading < 0 || e.webkitCompassAccuracy < 0) return; // compass not ready
      const want = angleDiff(e.webkitCompassHeading, y.top);
      if (this.#offset == null || (this.#rough && y.topFlat > 0.35)) {
        this.#offset = want;
        this.#rough = y.topFlat <= 0.35; // held upright: a first guess only
      } else {
        // trust the compass while the top edge points well away from vertical
        const trust = Math.max(0, y.topFlat - 0.35) * 0.03;
        this.#offset = norm(this.#offset + angleDiff(want, this.#offset) * trust);
      }
    } else if (e.absolute || e.type === 'deviceorientationabsolute') {
      this.#offset = 0; // Android: alpha is already measured from magnetic north
    } else return;
    this.heading = norm(y.look + this.#offset + this.#decl);
    this.active = true;
  }
}
