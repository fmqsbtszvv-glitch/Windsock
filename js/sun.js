// Where the sun is, for a place and time (NOAA's short formula, good to about
// half a degree). The sky uses this, so it follows your real sunrise and sunset.

const R = Math.PI / 180;

export function sunPosition(date, lat, lon) {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * R;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
  const e = (23.439 - 0.00000036 * d) * R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = 18.697374558 + 24.06570982441908 * d;
  const H = (gmst * 15 + lon) * R - ra;
  const p = lat * R;
  const elevation = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H));
  const azimuth = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(H));
  return { elevation: elevation / R, azimuth: ((azimuth / R) % 360 + 360) % 360 };
}

export const TIMES = {
  dawn: { elevation: 5, azimuth: 82 },
  day: { elevation: 48, azimuth: 150 },
  sunset: { elevation: 3, azimuth: 278 },
  night: { elevation: -30, azimuth: 0 },
};
