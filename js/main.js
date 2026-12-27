import { World } from './world.js';
import { WindSim, angleDiff, norm } from './wind.js';
import { Compass } from './compass.js';
import { Haptics } from './haptics.js';
import { fetchWeather, describe, SCENE_COVER } from './weather.js';
import { sunPosition, TIMES } from './sun.js';
import { loadSettings, saveSettings, loadWeather, saveWeather } from './settings.js';
import { Panel, buildSettings, notice, stripeNotes } from './ui.js';

const REFRESH = 10 * 60e3;
const RETRY = 60e3;
const DEMO = { speed: 9, gust: 16, from: 250, tempC: 18, code: 2, cover: 45 };

const $ = (id) => document.getElementById(id);
const settings = loadSettings();
const saved = loadWeather();

let place = saved ? { lat: saved.lat, lon: saved.lon } : null;
let weather = null; // stays empty until real weather arrives
let problem = null; // why the wind on screen is not live
let started = false;
let heading = 20;
let dragHeading = heading;
let busy = false;
let lastTry = 0;

let world;
try {
  world = new World($('view'));
} catch (e) {
  $('start-note').textContent = 'This browser could not start 3D graphics. Close other tabs, then reload.';
  $('go').hidden = true;
  throw e;
}
const wind = new WindSim();
const compass = new Compass();
const haptics = new Haptics($('touch'));
const panel = new Panel(() => layout());
const sheet = buildSettings(settings, changed);

const shown = () => weather ?? DEMO;

/* ---------- picture ---------- */

function applyLook() {
  const w = shown();
  const d = describe(w.code);
  const pick = settings.background === 'pick';
  const scene = pick ? settings.weather : d.scene;
  const at = place ?? { lat: 39, lon: -new Date().getTimezoneOffset() / 4 };
  const sun = pick && settings.time !== 'live' ? TIMES[settings.time] : sunPosition(new Date(), at.lat, at.lon);
  const wet = !['clear', 'partly'].includes(scene);
  const env = {
    weather: scene,
    cover: pick ? SCENE_COVER[scene] : wet ? Math.max(w.cover, 85) : w.cover,
    heavy: pick ? 0.7 : d.heavy,
    ...sun,
  };
  world.setLook(settings.style, settings.colors, env, settings.background === 'black');

  const L = world.look;
  const tone = settings.background === 'black' ? 'black'
    : settings.style === 'blueprint' ? 'blueprint'
    : settings.style === 'neon' || L.bright < 0.2 ? 'dark' : 'light';
  document.documentElement.dataset.tone = tone;
  const top = { black: '#000000', blueprint: '#0f4a94' }[tone] ?? (settings.style === 'neon' ? '#07051a' : `#${L.zenith.getHexString()}`);
  document.querySelector('meta[name=theme-color]').content = top;
}

function layout() {
  if (!world) return;
  const probe = getComputedStyle($('top'));
  world.insets.top = started ? parseFloat(probe.top) + 34 : 50;
  const beside = matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
  world.insets.right = started && beside && (panel?.cover || sheet?.cover) ? 360 : 0;
  world.insets.bottom = !started ? (beside ? 20 : $('start').offsetHeight)
    : Math.max(beside ? 0 : sheet?.cover ?? 0, beside ? 0 : panel?.cover ?? 0, 20);
}

function changed(key) {
  saveSettings(settings);
  if (['style', 'colors', 'background', 'weather', 'time'].includes(key)) applyLook();
  if (key === 'panel') panel.size = settings.panel;
  if (key === 'awake') keepAwake();
  if (key === 'haptics') haptics.enabled = settings.haptics;
  refreshText();
}

/* ---------- words ---------- */

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function refreshText() {
  const w = shown();
  panel.update({
    w,
    sky: describe(w.code).label,
    settings,
    heading,
    compass: compass.active,
    age: weather ? `Updated ${clock(weather.at)}` : started ? 'Demo wind, not a real reading' : '',
  });
  if (!started) return;
  const old = weather && Date.now() - weather.at > REFRESH * 2.5;
  if (!weather) {
    notice({
      title: problem || busy === false ? 'Demo wind' : 'Finding your wind',
      text: problem?.text ?? 'Showing demo wind until it arrives.',
      action: problem ? 'Try again' : null,
      onTap: () => update(true),
    });
  } else if (old) {
    notice({ title: `Wind from ${clock(weather.at)}`, text: 'No newer reading yet.', action: 'Try again', onTap: () => update(true) });
  } else notice(null);
}

const hint = !haptics.canVibrate && !haptics.hasSwitch
  ? 'This browser has no way to make taps. On iPhone, haptics need iOS 18 or later.'
  : haptics.canVibrate
    ? 'Uses your phone’s vibration.'
    : 'iPhone web apps can only tap while you are touching the screen. Rest a finger on the windsock and move it slightly to feel the wind. Every tap has the same strength.';
$('haptic-hint').textContent = hint;

/* ---------- location and weather ---------- */

function locate() {
  return new Promise((ok, fail) => {
    if (!navigator.geolocation) return fail({ code: 0 });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => ok({ lat: coords.latitude, lon: coords.longitude }),
      fail,
      { maximumAge: 5 * 60e3, timeout: 20e3 },
    );
  });
}

async function update(now = false) {
  if (busy || (!now && Date.now() - lastTry < RETRY)) return;
  busy = true;
  lastTry = Date.now();
  if (now) problem = null;
  refreshText();
  let spot = null;
  try {
    spot = await locate();
  } catch (e) {
    problem = {
      text: e?.code === 1
        ? 'Location is off. Turn it on in the iPhone Settings app: Privacy & Security, Location Services, Safari Websites.'
        : 'Your location could not be found.',
    };
    // no fix this time, but a recent place is still good
    if (e?.code !== 1) spot = place;
  }
  if (spot) {
    place = spot;
    compass.setPlace(place.lat, place.lon);
    try {
      const first = !weather;
      weather = await fetchWeather(place.lat, place.lon);
      problem = null;
      saveWeather(weather);
      wind.set(weather, first && !world.sock.time);
      applyLook();
    } catch {
      problem = { text: navigator.onLine === false ? 'No internet connection.' : 'The weather service did not answer.' };
      if (!weather && saved) useSaved();
    }
  }
  busy = false;
  refreshText();
}

function useSaved() {
  weather = saved;
  wind.set(weather);
  applyLook();
}

setInterval(() => {
  if (!started || document.hidden) return;
  applyLook(); // the sun moves
  if (!weather || Date.now() - weather.at > REFRESH) update();
}, 30e3);

/* ---------- screen awake ---------- */

let lock = null;
async function keepAwake() {
  try {
    if (settings.awake && started && !document.hidden) lock ??= await navigator.wakeLock?.request('screen');
    else {
      await lock?.release();
      lock = null;
    }
    lock?.addEventListener('release', () => (lock = null), { once: true });
  } catch {
    lock = null; // low power mode can refuse; try again next time the app opens
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  last = 0;
  keepAwake();
  applyLook();
  if (started && (!weather || Date.now() - weather.at > REFRESH)) update(true);
});

/* ---------- touch ---------- */

$('go').addEventListener('click', () => {
  // iOS only shows the motion question if it is asked right inside the tap
  const motion = compass.start().catch(() => false);
  started = true;
  document.body.classList.remove('waiting');
  panel.size = settings.panel;
  haptics.enabled = settings.haptics;
  layout();
  keepAwake();
  motion.then(() => update(true));
});
$('panel').addEventListener('click', () => {
  settings.panel = settings.panel === 'full' ? 'compact' : 'full';
  changed('panel');
});
$('open-settings').addEventListener('click', () => {
  if (sheet.sheet.open) sheet.close();
  else sheet.open();
  layout();
});
$('close-settings').addEventListener('click', () => sheet.close());
sheet.sheet.addEventListener('close', layout);

const touch = $('touch');
let grab = null;
touch.addEventListener('pointerdown', (e) => {
  if (sheet.sheet.open) sheet.close();
  grab = e.clientX;
  touch.setPointerCapture?.(e.pointerId);
});
touch.addEventListener('pointermove', (e) => {
  if (grab == null) return;
  if (!compass.active) dragHeading = norm(dragHeading - (e.clientX - grab) * 0.35);
  grab = e.clientX;
});
for (const t of ['pointerup', 'pointercancel']) touch.addEventListener(t, () => (grab = null));
touch.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheet.sheet.open) sheet.close();
  if (e.target.closest?.('dialog, input')) return;
  if (e.key === 'ArrowLeft') dragHeading = norm(dragHeading - 5);
  if (e.key === 'ArrowRight') dragHeading = norm(dragHeading + 5);
});
addEventListener('resize', () => {
  world.resize();
  layout();
});

/* ---------- haptic cues ---------- */

const feel = (key) => started && settings.haptics && settings[key];
wind.onGust = (strength, build) => feel('hGusts') && haptics.gust(strength, build);
world.onLightning = (delay) => setTimeout(() => feel('hThunder') && haptics.thunder(), delay * 1000);

const cue = { into: false, back: false, quarter: null };
function headingCues() {
  const w = shown();
  const off = Math.abs(angleDiff(w.from, heading));
  // each cue has to be left behind before it can happen again
  if (w.speed >= 1) {
    if (off < 5 && !cue.into) feel('hFinder') && haptics.intoWind();
    cue.into = off < (cue.into ? 14 : 5);
    if (off > 175 && !cue.back) feel('hFinder') && haptics.windAtBack();
    cue.back = off > (cue.back ? 166 : 175);
  }
  const nearest = Math.round(heading / 90) % 4;
  const away = Math.abs(angleDiff(heading, nearest * 90));
  if (away > 8) cue.quarter = null;
  // a fast turn can jump clean over the mark, so compare sides too
  const side = Math.sign(angleDiff(heading, nearest * 90));
  if (cue.quarter !== nearest && (away < 1.5 || (cue.side && cue.near === nearest && side !== cue.side && away < 45))) {
    cue.quarter = nearest;
    feel('hCompass') && haptics.click();
  }
  cue.near = nearest;
  cue.side = side;
}

/* ---------- every frame ---------- */

let last = 0;
let textClock = 0;
let slow = 0;
function tick(now) {
  requestAnimationFrame(tick);
  if (document.hidden) return;
  const gap = last ? (now - last) / 1000 : 1 / 60;
  last = now;
  const dt = Math.min(gap, 0.1);

  const want = compass.active ? compass.heading : dragHeading;
  heading = norm(heading + angleDiff(want, heading) * (1 - Math.exp(-dt * 11)));
  wind.update(dt);
  world.update(dt, heading, { speed: wind.speed, dir: wind.dir });
  world.render();
  panel.turn(heading, shown().from);
  stripeNotes(world, settings, settings.style === 'blueprint' && started);
  if (started) headingCues();

  textClock -= dt;
  if (textClock <= 0) {
    textClock = 0.25;
    refreshText();
  }
  // If the phone can't keep up, draw fewer pixels. (Low Power Mode holds every
  // web page to 30 frames a second, which is fine and not a reason to.)
  slow = gap > 0.045 ? slow + 1 : Math.max(0, slow - 0.5);
  if (slow > 90 && world.quality > 0.55) {
    world.quality *= 0.8;
    world.resize();
    applyLook();
    slow = 0;
  }
}

panel.size = settings.panel;
wind.set(DEMO, true);
applyLook();
layout();
world.sock.settle(wind.mean, wind.from);
refreshText();
requestAnimationFrame(tick);

if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {}); // still works online
}
if (new URLSearchParams(location.search).has('test')) window.app = { world, wind, compass, haptics, settings, cue, applyLook, layout, refreshText, setHeading: (h) => (dragHeading = heading = h) };
