// Live weather from Open-Meteo (free, no key).

const URL_BASE = 'https://api.open-meteo.com/v1/forecast';

export async function fetchWeather(lat, lon) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    current: 'temperature_2m,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    wind_speed_unit: 'kn',
    timezone: 'auto',
  });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const res = await fetch(`${URL_BASE}?${q}`, { signal: abort.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
    const c = (await res.json()).current;
    if (!Number.isFinite(c?.wind_speed_10m)) throw new Error('Weather service sent no wind');
    return {
      speed: c.wind_speed_10m,
      gust: Math.max(c.wind_gusts_10m ?? c.wind_speed_10m, c.wind_speed_10m),
      from: c.wind_direction_10m ?? 0,
      tempC: c.temperature_2m,
      code: c.weather_code,
      cover: c.cloud_cover ?? 0,
      at: Date.now(),
      lat,
      lon,
    };
  } finally {
    clearTimeout(timer);
  }
}

// WMO weather codes: [label, scene, how heavy 0..1]
const CODES = {
  0: ['Clear', 'clear', 0], 1: ['Mostly clear', 'clear', 0], 2: ['Partly cloudy', 'partly', 0], 3: ['Overcast', 'overcast', 0],
  45: ['Fog', 'fog', 0.6], 48: ['Freezing fog', 'fog', 0.8],
  51: ['Light drizzle', 'drizzle', 0.3], 53: ['Drizzle', 'drizzle', 0.5], 55: ['Heavy drizzle', 'drizzle', 0.8],
  56: ['Freezing drizzle', 'drizzle', 0.4], 57: ['Freezing drizzle', 'drizzle', 0.8],
  61: ['Light rain', 'rain', 0.35], 63: ['Rain', 'rain', 0.6], 65: ['Heavy rain', 'rain', 1],
  66: ['Freezing rain', 'rain', 0.4], 67: ['Freezing rain', 'rain', 0.9],
  71: ['Light snow', 'snow', 0.3], 73: ['Snow', 'snow', 0.6], 75: ['Heavy snow', 'snow', 1], 77: ['Snow grains', 'snow', 0.3],
  80: ['Light showers', 'rain', 0.35], 81: ['Showers', 'rain', 0.6], 82: ['Heavy showers', 'rain', 1],
  85: ['Snow showers', 'snow', 0.4], 86: ['Heavy snow showers', 'snow', 1],
  95: ['Thunderstorm', 'storm', 0.7], 96: ['Storm with hail', 'storm', 0.8], 97: ['Heavy storm', 'storm', 1], 99: ['Storm with hail', 'storm', 1],
};

export function describe(code) {
  const [label, scene, heavy] = CODES[code] ?? ['Unknown sky', 'partly', 0];
  return { label, scene, heavy };
}

/** Cloud cover to use when a scene is picked by hand. */
export const SCENE_COVER = { clear: 4, partly: 42, overcast: 100, fog: 100, drizzle: 92, rain: 100, storm: 100, snow: 100 };
