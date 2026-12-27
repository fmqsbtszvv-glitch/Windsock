// Colors and light for a given weather, cloud cover and sun height.

import { Color, Vector3 } from '../vendor/three.min.js';

const c = (h) => new Color(h);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const step = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// sun height, sky overhead, sky at the horizon, sunlight, ambient, cloud lit, cloud shade
const KEYS = [
  [-18, '#040917', '#0d1830', '#8ea6dc', '#26345a', '#2b3857', '#141c33'],
  [-9, '#0b1638', '#2b3562', '#8ea6dc', '#34426c', '#424c78', '#1f2748'],
  [-3, '#26376f', '#c97c78', '#e0857a', '#59628c', '#b0748c', '#4a4a78'],
  [1.5, '#466cae', '#ffb877', '#ff9a55', '#8f8fae', '#ffc09a', '#8f7a9e'],
  [9, '#3f86d2', '#e3e6dc', '#ffdca6', '#b3c1d2', '#fff1dc', '#b4bccd'],
  [24, '#2673d4', '#bfe0f2', '#fff4e0', '#c8d6e4', '#ffffff', '#bccbdb'],
];

// sky and horizon for thick cloud in daylight, and how much of the light it lets through
const THICK = {
  clear: ['#8697a8', '#c5ced5', 0.75],
  partly: ['#8697a8', '#c5ced5', 0.75],
  overcast: ['#8896a3', '#c6cdd2', 0.72],
  fog: ['#bcc4c8', '#ccd2d4', 0.7],
  drizzle: ['#7d8b98', '#b5bfc6', 0.64],
  rain: ['#64727f', '#a0acb5', 0.56],
  storm: ['#333c49', '#77838f', 0.42],
  snow: ['#a3aeb9', '#d5dce1', 0.8],
};

export function computeLook({ weather, cover, heavy, elevation, azimuth }) {
  let i = 0;
  while (i < KEYS.length - 2 && elevation > KEYS[i + 1][0]) i++;
  const [A, B] = [KEYS[i], KEYS[i + 1]];
  const t = step(A[0], B[0], elevation);
  const [zenith, horizon, sunlight, ambient, cloudLit, cloudShade] = [1, 2, 3, 4, 5, 6].map((k) => c(A[k]).lerp(c(B[k]), t));

  const day = step(-9, 10, elevation);
  const thick = THICK[weather];
  const wet = !['clear', 'partly'].includes(weather);
  const gray = wet ? 1 : step(70, 100, cover) * 0.8;
  const nightTint = c('#0c1424');
  const dusk = Math.exp(-(((elevation - 0.5) / 6) ** 2)) * 0.22;
  const thickAt = (hex) => c(hex).multiplyScalar(0.06 + 0.94 * day).add(nightTint.clone().multiplyScalar(1 - day)).lerp(horizon, dusk);
  zenith.lerp(thickAt(thick[0]), gray);
  horizon.lerp(thickAt(thick[1]), gray);
  cloudLit.lerp(thickAt(thick[1]).multiplyScalar(1.06), gray);
  cloudShade.lerp(thickAt(thick[0]).multiplyScalar(0.92), gray);
  const soft = c('#dfe5ea').multiplyScalar(0.12 + 0.88 * day);
  sunlight.lerp(soft, gray);
  ambient.lerp(soft.clone().multiplyScalar(0.9), gray * 0.8);

  const night = 1 - step(-8, 0, elevation);
  const sunUp = step(-1.5, 2, elevation);
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  const sunDir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  // at night the light comes from a moon opposite the sun
  const maz = az + Math.PI * 0.86;
  const moonDir = new Vector3(Math.sin(maz) * 0.84, 0.54, -Math.cos(maz) * 0.84).normalize();
  const lightDir = (sunUp > 0.05 ? sunDir.clone().setY(Math.max(sunDir.y, 0.12)) : moonDir.clone()).normalize();

  const fog = weather === 'fog' ? 0.022 + 0.02 * heavy
    : weather === 'snow' ? 0.0016 + 0.004 * heavy
    : ['rain', 'storm'].includes(weather) ? 0.001 + 0.0018 * heavy
    : weather === 'drizzle' ? 0.0022 : 0.00035;

  return {
    weather, cover, heavy, day, night, gray, fog, dusk: dusk / 0.22,
    zenith, horizon, sunlight, ambient, cloudLit, cloudShade,
    sunDir, moonDir, lightDir,
    direct: (1 - gray) * (1 - step(45, 100, cover) * 0.5), // how sharp the light and shadows are
    through: 1 - gray * (1 - thick[2]),
    disc: (1 - gray) * step(100, 60, cover) || 0,
    stars: night * (1 - gray) * (1 - step(30, 95, cover)),
    snowGround: weather === 'snow' ? 1 : 0,
    rain: { drizzle: 0.25 + 0.2 * heavy, rain: 0.4 + 0.6 * heavy, storm: 0.7 + 0.3 * heavy }[weather] ?? 0,
    drizzle: weather === 'drizzle',
    snow: weather === 'snow' ? 0.35 + 0.65 * heavy : 0,
    storm: weather === 'storm',
    bright: horizon.r * 0.3 + horizon.g * 0.59 + horizon.b * 0.11,
  };
}
