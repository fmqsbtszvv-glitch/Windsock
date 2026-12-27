# Windsock

A 3D windsock for the iPhone home screen. It shows the live wind where you are and turns to match the way your phone faces.

**Open it:** https://fmqsbtszvv-glitch.github.io/Windsock/

## Put it on your home screen

1. Open the link in **Safari**.
2. Tap the **Share** button. In newer versions of Safari it is behind the **•••** button.
3. Tap **Add to Home Screen**. If you see **Open as Web App**, leave it on. Tap **Add**.
4. Open Windsock from the home screen, tap **Start**, and allow motion and location.

## How it reads the wind

- Wind, gusts, temperature and sky come from [Open-Meteo](https://open-meteo.com/) (free, no key), about every 10 minutes.
- Each of the 5 stripes fills out at about 3 knots. Nearly straight means 15 knots or more. The blueprint style labels each stripe.
- Between updates, small shifts and gusts are simulated from the reported gust speed.
- The iPhone compass measures from magnetic north and wind is reported from true north, so the app corrects for the difference where you are (World Magnetic Model 2025, good through late 2029).

## Haptics in a web app

Safari has no vibration API. Apple's own switch control does tap, so the app slides an invisible switch under your finger. That means:

- You feel taps while a finger rests on the screen and moves slightly. They can't reach you with your hands off the screen (iOS 18.0 to 18.3 could).
- Every tap is the same light one, so gusts and thunder are patterns of taps.
- It needs iOS 18 or later, with System Haptics on in Settings, Sounds & Haptics.

Full control of the Taptic Engine needs a native app.

## Working on it

There is no build step. Serve the folder (`python3 -m http.server`) and open it. Drag or use the arrow keys to turn. After changing any file, raise `VERSION` in `sw.js` so phones pick up the new copy. GitHub Pages publishes the `gh-pages` branch.

| File | What it does |
| --- | --- |
| `js/main.js` | Ties everything together: location, refresh, touch, cues |
| `js/wind.js` | Turns the report into a moving wind with gusts |
| `js/sock.js` | How the sock moves, and its shape |
| `js/world.js`, `js/airfield.js`, `js/shaders.js` | The 3D view, the airfield and the six styles |
| `js/look.js`, `js/sun.js` | Sky colors, light, and where the sun is |
| `js/weather.js` | The Open-Meteo request and weather codes |
| `js/compass.js` | Heading from the compass and gyroscope |
| `js/haptics.js` | Taps |
| `js/ui.js`, `js/settings.js` | Wind panel, settings, saved choices |

Bundled: [Three.js](https://threejs.org/) 0.188 (MIT), [geomagnetism](https://github.com/naturalatlas/geomagnetism) (Apache-2.0), [B612](https://github.com/polarsys/b612) font (OFL). Licenses are next to each file.
