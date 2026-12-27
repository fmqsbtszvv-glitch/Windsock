// Taps from a web app on iPhone.
//
// Safari has no vibration API. The one thing that does tap is Apple's own
// switch control (<input type="checkbox" switch>, iOS 18 and later). Three
// ways to use it, all giving the same single light tap:
//
//   hold    While a finger rests on the scene, an invisible switch sits under
//           it. Sliding the switch under the finger makes iOS give a tap the
//           next time the finger moves even slightly. This is the route that
//           works on current iOS versions.
//   click   Older versions also tap when code clicks a switch: any time on iOS
//           18.0 to 18.3, and for about a second after a touch up to iOS 26.4.
//           Apple closed this in iOS 26.5. Trying it there does nothing.
//   native  The toggles in Settings are real switches, so they always tap.
//
// Phones with navigator.vibrate (Android) use that instead.

const STALE = 700; // ms: a tap that could not be delivered by then is dropped

export class Haptics {
  #queue = [];
  #holding = false;
  #right = false;

  constructor(layer) {
    this.layer = layer;
    this.canVibrate = typeof navigator.vibrate === 'function';
    const probe = document.createElement('input');
    this.hasSwitch = 'switch' in probe;

    // the switch under your finger
    this.pad = this.#makeSwitch();
    this.pad.className = 'pad';
    layer.append(this.pad);
    this.#place(false);

    // the switch that code clicks
    this.label = document.createElement('label');
    this.label.className = 'ghost';
    this.label.ariaHidden = 'true';
    this.label.append(this.#makeSwitch());
    document.body.append(this.label);

    layer.addEventListener('pointerdown', () => {
      this.#holding = true;
      this.pad.checked = false;
      this.#place(false);
    }, true);
    layer.addEventListener('pointermove', () => this.#holding && this.#deliver(), true);
    const end = () => {
      this.#holding = false;
      requestAnimationFrame(() => {
        if (this.#holding) return;
        this.pad.checked = false;
        this.#place(false);
      });
    };
    layer.addEventListener('pointerup', end, true);
    layer.addEventListener('pointercancel', end, true);
  }

  get holding() {
    return this.#holding;
  }

  set enabled(on) {
    // with the pad off, touches go to the plain layer and nothing ever taps
    this.pad.style.pointerEvents = on && this.hasSwitch && !this.canVibrate ? 'auto' : 'none';
    if (!on) this.#queue.length = 0;
  }

  #makeSwitch() {
    const i = document.createElement('input');
    i.type = 'checkbox';
    i.setAttribute('switch', '');
    i.tabIndex = -1;
    i.ariaHidden = 'true';
    return i;
  }

  // The pad is ten screens wide. Parked one way the finger is on its left
  // part, parked the other way on its right part. Going from one to the other
  // is what flips the switch and makes the tap.
  #place(right) {
    this.#right = right;
    this.pad.style.transform = `translateX(${right ? -80 : -10}%)`;
    this.pad.getBoundingClientRect(); // apply it before Safari looks
  }

  #deliver() {
    const now = performance.now();
    while (this.#queue.length && now - this.#queue[0] > STALE) this.#queue.shift();
    if (!this.#queue.length || this.#queue[0] > now) return;
    this.#queue.shift();
    this.#place(!this.#right);
  }

  /** Play taps at these times (ms from now). */
  play(times) {
    if (this.canVibrate) {
      const pattern = [];
      times.forEach((t, i) => {
        if (i) pattern.push(Math.max(10, t - times[i - 1] - 12));
        pattern.push(12);
      });
      if (times[0] > 0) setTimeout(() => navigator.vibrate(pattern), times[0]);
      else navigator.vibrate(pattern);
      return;
    }
    if (!this.hasSwitch) return;
    const now = performance.now();
    this.#queue = [...this.#queue, ...times.map((t) => now + t)].sort((a, b) => a - b).slice(0, 40);
    for (const t of times) setTimeout(() => !this.#holding && this.label.click(), t);
  }

  /** Taps that speed up as the gust builds. */
  gust(strength, build) {
    const n = 3 + Math.round(strength * 5);
    const ms = build * 1000 + 250;
    this.play(Array.from({ length: n }, (_, i) => ms * (1 - (1 - i / (n - 1 || 1)) ** 1.8)));
  }
  intoWind() {
    this.play([0]);
  }
  windAtBack() {
    this.play([0, 160]);
  }
  click() {
    this.play([0]);
  }
  /** A crack, then a rumble that thins out. */
  thunder() {
    const t = [0, 45, 90];
    for (let at = 190, gap = 60; at < 1500; at += gap, gap *= 1.16) t.push(at + Math.random() * 25);
    this.play(t);
  }
}
