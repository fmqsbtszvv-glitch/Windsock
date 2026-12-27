// The wind panel, compass ring, messages and settings sheet.

import { angleDiff, norm } from './wind.js';
import { COLORS } from './settings.js';
import { STYLES } from './world.js';

const $ = (id) => document.getElementById(id);
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const point = (d) => POINTS[Math.round(norm(d) / 22.5) % 16];
const deg = (d) => `${Math.round(norm(d)) % 360}°`;

export const UNITS = {
  mph: { name: 'mph', k: 1.150779, dp: 0 },
  kn: { name: 'knots', k: 1, dp: 0 },
  kmh: { name: 'km/h', k: 1.852, dp: 0 },
  ms: { name: 'm/s', k: 0.514444, dp: 1 },
};
export const speedText = (knots, unit) => (knots * UNITS[unit].k).toFixed(UNITS[unit].dp);

/** Plain words for how the wind meets you. from and facing in degrees. */
export function relativeWind(from, facing, knots) {
  if (knots < 1) return 'Calm';
  const d = angleDiff(from, facing);
  const side = d < 0 ? 'left' : 'right';
  const a = Math.abs(d);
  if (a <= 20) return 'Headwind';
  if (a < 60) return `Headwind, a little from the ${side}`;
  if (a <= 120) return `Crosswind from the ${side}`;
  if (a < 160) return `Tailwind, a little from the ${side}`;
  return 'Tailwind';
}

const set = (el, text) => el.textContent !== text && (el.textContent = text);

export class Panel {
  #size = '';

  constructor(onResize) {
    this.el = $('panel');
    this.onResize = onResize;
    $('ring').innerHTML = ringMarkup();
    this.dial = $('dial');
    this.fly = $('fly');
    new ResizeObserver(() => this.onResize()).observe(this.el);
  }

  set size(v) {
    if (v === this.#size) return;
    this.#size = this.el.dataset.size = v;
    this.onResize();
  }

  /** How much of the bottom of the screen it covers. */
  get cover() {
    return this.el.offsetHeight ? innerHeight - this.el.getBoundingClientRect().top : 0;
  }

  /** Runs every frame, so only the ring. */
  turn(heading, windDir) {
    this.dial.setAttribute('transform', `rotate(${(-heading).toFixed(1)})`);
    this.fly.setAttribute('transform', `rotate(${(windDir - heading).toFixed(1)})`);
  }

  update({ w, sky, settings, heading, compass, age }) {
    const unit = settings.wind;
    set($('speed'), speedText(w.speed, unit));
    set($('unit'), UNITS[unit].name);
    set($('gust'), `Gusts to ${speedText(w.gust, unit)}`);
    set($('from'), w.speed < 0.5 ? 'No wind to speak of' : `From ${point(w.from)}, ${deg(w.from)}`);
    set($('relative'), relativeWind(w.from, heading, w.speed));
    set($('facing'), `Facing ${point(heading)}, ${deg(heading)}${compass ? '' : ' (drag to turn)'}`);
    const t = settings.temp === 'F' ? w.tempC * 1.8 + 32 : w.tempC;
    set($('sky'), `${Number.isFinite(t) ? `${Math.round(t)}°${settings.temp}, ` : ''}${sky.toLowerCase()}`);
    set($('age'), age);
  }
}

function ringMarkup() {
  let ticks = '';
  for (let a = 0; a < 360; a += 15) {
    if (a % 90 === 0) continue;
    const long = a % 45 === 0;
    ticks += `<line class="tick${long ? '' : ' minor'}" y1="-50" y2="${long ? -43 : -46}" transform="rotate(${a})"/>`;
  }
  const letters = ['N', 'E', 'S', 'W'].map((c, i) => `<text y="-45" transform="rotate(${i * 90})">${c}</text>`).join('');
  // a windsock seen from above: open end toward the wind, tail downwind
  const half = (y) => 11 - (y + 27) * 0.115;
  const band = (y0, y1) => `<path class="band" d="M${-half(y0)} ${y0}L${half(y0)} ${y0}L${half(y1)} ${y1}L${-half(y1)} ${y1}Z"/>`;
  return `<circle class="rim" r="54"/>
    <path class="lubber" d="M0 -52l-5 -8h10z"/>
    <g id="dial">${ticks}${letters}</g>
    <g id="fly"><path class="fly" d="M-11 -27L11 -27L${half(27)} 27L${-half(27)} 27Z"/>${band(-16.2, -5.4)}${band(5.4, 16.2)}</g>`;
}

/* ---------- message at the top ---------- */

let noticeTap = null;
export function notice(msg) {
  const el = $('notice');
  el.hidden = !msg;
  if (!msg) return;
  set($('notice-title'), msg.title);
  set($('notice-text'), msg.text ?? '');
  $('notice-action').hidden = !msg.action;
  set($('notice-action'), msg.action ?? '');
  noticeTap = msg.onTap;
}
$('notice-action').addEventListener('click', () => noticeTap?.());

/* ---------- settings ---------- */

const WEATHERS = [['clear', 'Clear'], ['partly', 'Partly cloudy'], ['overcast', 'Overcast'], ['fog', 'Fog'], ['drizzle', 'Drizzle'], ['rain', 'Rain'], ['storm', 'Storm'], ['snow', 'Snow']];
const TIMES = [['live', 'Now'], ['dawn', 'Dawn'], ['day', 'Day'], ['sunset', 'Sunset'], ['night', 'Night']];

// a little sock, drawn the way each style draws it
const SHAPE = (i) => {
  const x = (k) => 20 + k * 10.6;
  const h = (k) => 9.5 - k * 1.05;
  const y = (k) => 16 + k * k * 0.35;
  return `M${x(i)} ${y(i) - h(i)}L${x(i + 1)} ${y(i + 1) - h(i + 1)}L${x(i + 1)} ${y(i + 1) + h(i + 1)}L${x(i)} ${y(i) + h(i)}Z`;
};
function sockIcon(stripes, { bg = 'none', stroke = 'none', pole = '#8896a3', width = 1.6, extra = '' } = {}) {
  return `<svg viewBox="0 0 92 38" aria-hidden="true"><rect width="92" height="38" fill="${bg}"/>${extra}
    <path d="M13 4V38M13 9H20M13 23H20" stroke="${pole}" stroke-width="2.4" fill="none"/>
    ${stripes.map((c, i) => `<path d="${SHAPE(i)}" fill="${c}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>`).join('')}</svg>`;
}
const none = Array(5).fill('none');
const oj = ['#ff5a14', '#fff', '#ff5a14', '#fff', '#ff5a14'];
const STYLE_ICONS = {
  cel: sockIcon(oj, { bg: '#6fb0ee', stroke: '#14151c', pole: '#e8ecef' }),
  realistic: `<svg viewBox="0 0 92 38" aria-hidden="true"><defs><linearGradient id="gs" x2="0" y2="1"><stop stop-color="#3f86d2"/><stop offset="1" stop-color="#d5e6ee"/></linearGradient><linearGradient id="gf" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient></defs><rect width="92" height="38" fill="url(#gs)"/><path d="M13 4V38M13 9H20M13 23H20" stroke="#cdd3d8" stroke-width="2.4"/>${oj.map((c, i) => `<path d="${SHAPE(i)}" fill="${c}"/><path d="${SHAPE(i)}" fill="url(#gf)"/>`).join('')}</svg>`,
  outline: sockIcon(none, { bg: '#dce7ef', stroke: '#10151d', pole: '#10151d', width: 1.3 }),
  neon: sockIcon(none, { bg: '#0a0720', stroke: '#ff6a2b', pole: '#22d3ff', width: 1.8 }),
  pixel: `<svg viewBox="0 0 92 38" aria-hidden="true" shape-rendering="crispEdges"><rect width="92" height="38" fill="#6fb0ee"/><path d="M12 4h4v34h-4zM16 8h4v3h-4zM16 20h4v3h-4z" fill="#e8ecef"/>${oj.map((c, i) => `<rect x="${20 + i * 12}" y="${4 + i * 3}" width="12" height="${20 - i * 3}" fill="${c}"/><rect x="${20 + i * 12}" y="${20}" width="12" height="4" fill="#000" opacity=".25"/>`).join('')}</svg>`,
  blueprint: sockIcon(none, { bg: '#0f4a94', stroke: '#eef6ff', pole: '#eef6ff', width: 1.1, extra: '<path d="M0 9.5H92M0 19H92M0 28.5H92M23 0V38M46 0V38M69 0V38" stroke="#4f86c4" stroke-width=".6"/>' }),
};

export function buildSettings(settings, onChange) {
  const picks = (key, options, n = 3) =>
    `<div class="picks" style="--n:${n}">${options.map(([v, label, icon = '']) =>
      `<label><input type="radio" name="${key}" value="${v}"${settings[key] === v ? ' checked' : ''}><span>${icon}${label}</span></label>`).join('')}</div>`;
  const toggle = (key, label, note = '') =>
    `<label class="toggle"><span>${label}${note ? `<small>${note}</small>` : ''}</span><input type="checkbox" switch name="${key}"${settings[key] ? ' checked' : ''}></label>`;

  const form = $('options');
  form.innerHTML = `
    <fieldset><legend>Style</legend>${picks('style', Object.entries(STYLES).map(([k, s]) => [k, s.name, STYLE_ICONS[k]]))}</fieldset>
    <fieldset><legend>Sock colors</legend>${picks('colors', Object.entries(COLORS).map(([k, c]) => [k, c.name, sockIcon(c.stripes, { stroke: 'rgb(20 21 28 / .35)', width: 0.8 })]))}</fieldset>
    <fieldset><legend>Background</legend>
      ${picks('background', [['live', 'Live weather'], ['pick', 'Choose'], ['black', 'Pure black']])}
      <div id="scene-picks" class="sub"><p>Weather</p>${picks('weather', WEATHERS, 4)}
      <div class="sub"><p>Time of day</p>${picks('time', TIMES, 5)}</div></div>
    </fieldset>
    <fieldset><legend>Wind panel</legend>${picks('panel', [['full', 'Full'], ['compact', 'Compact'], ['hidden', 'Hidden']])}
      <p class="hint">Tapping the panel switches between full and compact.</p></fieldset>
    <fieldset><legend>Wind speed</legend>${picks('wind', Object.entries(UNITS).map(([k, u]) => [k, u.name]), 4)}</fieldset>
    <fieldset><legend>Temperature</legend>${picks('temp', [['F', 'Fahrenheit'], ['C', 'Celsius']], 2)}</fieldset>
    <fieldset><legend>Screen</legend>${toggle('awake', 'Keep screen awake', 'Uses more battery while Windsock is open')}</fieldset>
    <fieldset id="haptic-set"><legend>Haptics</legend>
      ${toggle('haptics', 'Haptics')}
      ${toggle('hGusts', 'Gusts', 'Taps that build as a gust arrives')}
      ${toggle('hFinder', 'Wind finder', 'One tap facing the wind, two with it at your back')}
      ${toggle('hCompass', 'Compass clicks', 'A tap at north, east, south and west')}
      ${toggle('hThunder', 'Thunder', 'A rumble after lightning')}
      <p class="hint" id="haptic-hint"></p></fieldset>
    <fieldset><legend>About</legend><p class="hint">Weather by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>. The sock sits near the reported average, and the small shifts and gusts between updates are simulated from the reported gust speed.</p></fieldset>`;

  const sync = () => {
    $('scene-picks').hidden = settings.background !== 'pick';
    $('haptic-set').toggleAttribute('data-off', !settings.haptics);
  };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', ({ target: t }) => {
    settings[t.name] = t.type === 'checkbox' ? t.checked : t.value;
    sync();
    onChange(t.name);
  });
  sync();

  const sheet = $('settings');
  return {
    sheet,
    open: () => {
      for (const i of form.elements) if (i.name) i.checked = i.type === 'checkbox' ? !!settings[i.name] : settings[i.name] === i.value;
      sync();
      sheet.show();
    },
    close: () => sheet.close(),
    get cover() {
      return sheet.open ? sheet.offsetHeight : 0;
    },
  };
}

/* ---------- blueprint notes: what each stripe means ---------- */

export function stripeNotes(world, settings, show) {
  const svg = $('marks');
  if (!show) {
    if (svg.childElementCount) svg.replaceChildren();
    return;
  }
  if (!svg.childElementCount) svg.innerHTML = '<g><line/><text/></g>'.repeat(5);
  const { sock } = world;
  const [a, b] = [world.project(sock.at[0]), world.project(sock.at[sock.rows])];
  svg.style.opacity = Math.hypot(a.x - b.x, a.y - b.y) < 90 ? 0 : 1; // seen end on, there is nowhere to write
  let last = null;
  [...svg.children].forEach((g, i) => {
    const s = Math.round(((i + 1) / 5) * sock.rows);
    const p = world.project(sock.at[s]);
    const q = world.project(sock.at[s - 4]);
    const len = Math.hypot(p.x - q.x, p.y - q.y);
    // step off to the upper side of the sock
    let [nx, ny] = [(p.y - q.y) / (len || 1), -(p.x - q.x) / (len || 1)];
    if (ny > 0 || (Math.abs(ny) < 0.05 && nx < 0)) [nx, ny] = [-nx, -ny];
    const at = { x: p.x + nx * 46, y: p.y + ny * 46 };
    const crowded = len < 7 || (last && Math.hypot(at.x - last.x, at.y - last.y) < 24) || at.x < 14 || at.x > world.w - (i === 4 ? 30 : 14);
    g.style.opacity = crowded ? 0 : 1;
    if (crowded) return;
    last = at;
    const [line, text] = g.children;
    Object.entries({ x1: p.x + nx * 22, y1: p.y + ny * 22, x2: p.x + nx * 36, y2: p.y + ny * 36 }).forEach(([k, v]) => line.setAttribute(k, v.toFixed(1)));
    text.setAttribute('x', at.x.toFixed(1));
    text.setAttribute('y', (at.y + 4).toFixed(1));
    set(text, `${(UNITS[settings.wind].k * 3 * (i + 1)).toFixed(0)}${i === 4 ? `+ ${UNITS[settings.wind].name}` : ''}`);
  });
}
