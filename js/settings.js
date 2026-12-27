// Your choices, remembered on this device.

const KEY = 'windsock.settings.v2';
const LAST = 'windsock.weather.v2';
const imperial = /-(US|LR|MM)$/i.test(navigator.language || '');

export const DEFAULTS = {
  style: 'cel',
  colors: 'classic',
  background: 'live', // live | pick | black
  weather: 'clear', // used when background is 'pick'
  time: 'live',
  panel: 'full', // full | compact | hidden
  temp: imperial ? 'F' : 'C',
  wind: imperial ? 'mph' : 'kmh',
  awake: true,
  haptics: true,
  hGusts: true,
  hFinder: true,
  hCompass: true,
  hThunder: true,
};

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private browsing or full storage: carry on without remembering
  }
};

export const loadSettings = () => ({ ...DEFAULTS, ...(read(KEY) ?? {}) });
export const saveSettings = (s) => write(KEY, s);

export function loadWeather() {
  const w = read(LAST);
  return w && Number.isFinite(w.speed) && Date.now() - w.at < 3 * 3600e3 ? w : null;
}
export const saveWeather = (w) => write(LAST, w);

export const COLORS = {
  classic: { name: 'Orange and white', stripes: ['#ff5a14', '#fbf7ef', '#ff5a14', '#fbf7ef', '#ff5a14'] },
  red: { name: 'Red and white', stripes: ['#d8202c', '#fbf7ef', '#d8202c', '#fbf7ef', '#d8202c'] },
  white: { name: 'All white', stripes: ['#fbf8f1', '#fbf8f1', '#fbf8f1', '#fbf8f1', '#fbf8f1'] },
  orange: { name: 'All orange', stripes: ['#ff5a14', '#ff5a14', '#ff5a14', '#ff5a14', '#ff5a14'] },
  rainbow: { name: 'Rainbow', stripes: ['#e8303a', '#ff9417', '#ffd62e', '#2fb457', '#2f73e0'] },
  yellow: { name: 'Yellow and black', stripes: ['#ffcf1f', '#23252b', '#ffcf1f', '#23252b', '#ffcf1f'] },
  blue: { name: 'Blue and white', stripes: ['#1f5fd0', '#fbf7ef', '#1f5fd0', '#fbf7ef', '#1f5fd0'] },
  pink: { name: 'Pink and teal', stripes: ['#ff4f93', '#12b5ad', '#ff4f93', '#12b5ad', '#ff4f93'] },
};
