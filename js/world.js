// The 3D view. x is east, y is up, z is south; the pole stands at the origin.
// The wind and the airfield never turn. Only the camera does, with your phone.

import * as T from '../vendor/three.min.js';
import { Windsock } from './sock.js';
import { buildAirfield } from './airfield.js';
import { computeLook } from './look.js';
import { COLORS } from './settings.js';
import * as S from './shaders.js';

export const STYLES = {
  cel: { name: 'Cel-shaded', n: 0 },
  realistic: { name: 'Realistic', n: 1 },
  outline: { name: 'Outline', n: 2, lines: true },
  neon: { name: 'Neon', n: 3, lines: true },
  pixel: { name: 'Pixel art', n: 4 },
  blueprint: { name: 'Blueprint', n: 5, lines: true },
};

const RAD = Math.PI / 180;
const MS = 0.514444; // knots to meters per second
const EYE = 1.65;
const color = (h) => new T.Color(h);
const lerp = (a, b, k) => a + (b - a) * k;

/* ---------- painted textures ---------- */

function cloudAtlas() {
  // four cumulus shapes side by side; red channel marks the sunlit part
  const [w, h] = [512, 256];
  const cv = Object.assign(document.createElement('canvas'), { width: w * 4, height: h });
  const g = cv.getContext('2d');
  const shapes = [
    [[110, 178, 44], [180, 140, 62], [270, 112, 84], [360, 146, 62], [425, 184, 38]],
    [[90, 186, 34], [150, 160, 50], [225, 128, 66], [305, 150, 54], [372, 120, 62], [438, 176, 42]],
    [[140, 180, 40], [215, 138, 70], [300, 156, 56], [372, 186, 34]],
    [[70, 192, 28], [135, 172, 44], [210, 152, 56], [290, 104, 78], [372, 158, 52], [440, 190, 30]],
  ];
  shapes.forEach((blobs, i) => {
    g.save();
    g.translate(i * w, 0);
    g.beginPath();
    g.rect(0, 0, w, 220);
    g.clip();
    g.fillStyle = 'rgb(0,0,0)';
    const shape = new Path2D();
    for (const [x, y, r] of blobs) shape.addPath(circle(x, y, r));
    shape.addPath(circle(256, 200, 60));
    shape.rect(blobs[0][0], 176, blobs.at(-1)[0] - blobs[0][0], 44);
    g.fill(shape);
    g.clip(shape);
    g.fillStyle = 'rgb(140,0,0)';
    for (const [x, y, r] of blobs) g.fill(circle(x - 3, y - r * 0.16, r * 0.98));
    g.fillStyle = 'rgb(255,0,0)';
    for (const [x, y, r] of blobs) g.fill(circle(x - r * 0.1, y - r * 0.36, r * 0.86));
    g.restore();
  });
  const t = new T.CanvasTexture(cv);
  t.colorSpace = T.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  return t;
  function circle(x, y, r) {
    const p = new Path2D();
    p.arc(x, y, r, 0, 7);
    return p;
  }
}

function fabricBump() {
  const n = 512;
  const cv = Object.assign(document.createElement('canvas'), { width: n, height: n });
  const g = cv.getContext('2d');
  g.fillStyle = '#808080';
  g.fillRect(0, 0, n, n);
  // long soft creases running down the sock
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * n;
    const y = Math.random() * n;
    const len = 40 + Math.random() * 130;
    const lean = (Math.random() - 0.5) * 50;
    const light = Math.random() > 0.5 ? 255 : 0;
    for (const wrapX of [-n, 0, n]) {
      g.strokeStyle = `rgba(${light},${light},${light},0.05)`;
      for (let w = 9; w > 1; w -= 2) {
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x + wrapX, y);
        g.quadraticCurveTo(x + wrapX + lean, y + len / 2, x + wrapX + lean * 0.4, y + len);
        g.stroke();
      }
    }
  }
  // stitched seams between the stripes
  for (let s = 0; s <= 5; s++) {
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, (s * n) / 5 - 4, n, 8);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, (s * n) / 5 - 1, n, 2);
  }
  const t = new T.CanvasTexture(cv);
  t.wrapS = T.RepeatWrapping;
  return t;
}

/* ---------- the world ---------- */

export class World {
  sock = new Windsock();
  insets = { top: 60, bottom: 260, right: 0 };
  #shown = { top: 60, bottom: 260, right: 0, dist: 11, pan: 0, focal: 0 };
  #drift = new T.Vector2(40, 10);
  #fall = new T.Vector3();
  #flash = 0;
  #boltAge = 9;
  #nextBolt = 2.5;
  time = 0;
  onLightning = null;

  constructor(canvas) {
    this.canvas = canvas;
    this.gl = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.autoClear = false;
    this.gl.outputColorSpace = T.LinearSRGBColorSpace; // the final shader converts
    this.gl.shadowMap.type = T.PCFShadowMap;
    this.quality = 1;

    // values shared by every shader
    const u = (this.u = {
      time: { value: 0 }, fog: { value: 0 }, flash: { value: 0 }, bands: { value: 1 },
      lit: { value: color('#fff') }, shade: { value: color('#888') },
      horizon: { value: color('#fff') }, zenith: { value: color('#fff') }, sunlight: { value: color('#fff') },
      cloudLit: { value: color('#fff') }, cloudShade: { value: color('#ccc') },
      sunDir: { value: new T.Vector3() }, moonDir: { value: new T.Vector3() }, lightDir: { value: new T.Vector3(0, 1, 0) },
      cover: { value: 0 }, drift: { value: this.#drift },
    });

    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(60, 1, 0.3, 4000);
    this.#sky();
    this.field = buildAirfield(this.sock);
    this.scene.add(this.field.world);
    for (const m of [...this.field.far, ...this.field.near]) this.#dress(m);
    this.#sockMesh();
    this.#lights();
    this.#clouds();
    this.#falling();
    this.#bolt();
    this.#final();
    this.resize();
  }

  #flat(uniforms, fragmentShader = S.FLAT_FRAG, extra = {}) {
    return new T.ShaderMaterial({ uniforms: { ...this.u, ...uniforms }, vertexShader: S.FLAT_VERT, fragmentShader, side: T.DoubleSide, ...extra });
  }

  #sky() {
    this.skyU = {
      ...this.u,
      mode: { value: 0 }, line: { value: color('#fff') }, disc: { value: 1 }, stars: { value: 0 },
      night: { value: 0 }, foggy: { value: 0 }, gray: { value: 0 }, skyDrift: { value: 0 },
      drift: { value: new T.Vector2() },
    };
    this.sky = new T.Mesh(
      new T.SphereGeometry(100, 48, 32),
      new T.ShaderMaterial({ uniforms: this.skyU, vertexShader: S.SKY_VERT, fragmentShader: S.SKY_FRAG, side: T.BackSide, depthWrite: false }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  #dress(m) {
    const d = m.userData;
    d.flat = this.#flat({ base: { value: color(d.base) }, haze: { value: d.haze }, relief: { value: d.ground || d.mark || d.id === 3 || d.id === 4 ? 0 : 1 } });
    d.idMat = this.#flat({ id: { value: d.id }, weight: { value: d.weight }, ink: { value: d.ink } }, S.ID_FRAG);
    if (d.metal || d.id === 7) {
      d.real = new T.MeshStandardMaterial({ color: d.base, roughness: d.metal ? 0.45 : 0.95, metalness: d.metal ? 0.35 : 0 });
      m.castShadow = m.receiveShadow = true;
    }
    if (d.beacon) d.real = new T.MeshBasicMaterial({ color: d.base });
    if (d.ground) {
      d.real = new T.MeshStandardMaterial({ color: d.base, roughness: 1 });
      d.real.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGround;\n${S.NOISE}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            float gd = distance(cameraPosition, vGround);
            vec2 gp = vGround.xz;
            float blades = vnoise(gp * vec2(26.0, 9.0)) * 0.6 + vnoise(gp * 47.0) * 0.4;
            float tufts = fbm(gp * 0.9);
            float patches = fbm(gp * 0.035);
            float mown = smoothstep(-0.25, 0.25, sin(gp.x * 0.42 + 0.5));
            diffuseColor.rgb *= 0.62 + 0.42 * patches + 0.30 * tufts + (blades - 0.5) * 0.75 * exp(-gd * 0.045) + mown * 0.09;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.02, 0.72), patches * 0.5);`);
      };
      m.receiveShadow = true;
    }
    m.material = d.flat;
  }

  #sockMesh() {
    const stripes = Array.from({ length: 5 }, () => color('#fff'));
    this.sockU = { stripes: { value: stripes }, lit: { value: color('#fff') }, shade: { value: color('#888') }, lamp: { value: 0 }, lampDir: { value: new T.Vector3(0, 1, 0) } };
    const m = (this.sockObj = new T.Mesh(this.sock.geometry));
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    const real = new T.MeshStandardMaterial({ roughness: 0.78, side: T.DoubleSide, bumpMap: fabricBump(), bumpScale: 2.2 });
    real.defines = { ...real.defines, USE_UV: '' };
    real.onBeforeCompile = (s) => {
      s.uniforms.stripes = this.sockU.stripes;
      s.uniforms.glowThrough = this.glowThrough = { value: 1 };
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 stripes[5];\nuniform float glowThrough;')
        .replace('#include <color_fragment>', `
          diffuseColor.rgb = stripes[int(clamp(floor(vUv.y * 5.0), 0.0, 4.0))];
          vec2 thread = abs(fract(vUv * vec2(520.0, 620.0)) - 0.5);
          float near = 1.0 - smoothstep(0.2, 0.7, fwidth(vUv.y * 620.0));
          diffuseColor.rgb *= 1.0 - near * 0.10 * (thread.x + thread.y);
          diffuseColor.rgb *= gl_FrontFacing ? 1.0 : 0.62;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            // thin nylon: sun on the far side glows through
            float back = max(0.0, -dot(normal, directionalLights[0].direction));
            reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * back * 0.20 * glowThrough;
          #endif`);
    };
    m.userData = {
      flat: this.#flat(this.sockU, S.SOCK_FRAG),
      idMat: this.#flat({ seams: (this.seams = { value: 0 }) }, S.SOCK_ID_FRAG),
      real,
    };
    m.material = m.userData.flat;
    this.scene.add(m);

    // cartoon shadow: the sock and pole squashed onto the grass along the light
    this.shadowMat = new T.ShaderMaterial({
      uniforms: { ...this.u, tint: { value: color('#345') } },
      vertexShader: `uniform vec3 lightDir;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          w.xz -= lightDir.xz / max(lightDir.y, 0.22) * w.y;
          w.y = 0.02;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: 'uniform vec3 tint; void main() { gl_FragColor = vec4(tint, 0.0); }',
      side: T.DoubleSide,
    });
    this.shadows = [];
    for (const src of [m, ...this.field.near.filter((n) => n.userData.metal)]) {
      const s = new T.Mesh(src.geometry, this.shadowMat);
      s.frustumCulled = false;
      s.position.copy(src.position);
      s.quaternion.copy(src.quaternion);
      (src === m ? this.scene : src.parent).add(s);
      this.shadows.push(s);
    }
  }

  #lights() {
    this.hemi = new T.HemisphereLight('#fff', '#5a6b48', 1);
    this.sun = new T.DirectionalLight('#fff', 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 3;
    this.sun.target.position.set(0, 2.5, 0);
    this.lamp = new T.PointLight('#fff0d8', 0, 9, 1.4); // airports light their windsocks at night
    this.scene.add(this.hemi, this.sun, this.sun.target, this.lamp);

    this.beads = new T.Points(this.field.lights, new T.PointsMaterial({ color: '#ffdf9e', size: 3, sizeAttenuation: false, transparent: true, depthWrite: false }));
    this.scene.add(this.beads);
  }

  #clouds() {
    const n = 70;
    const g = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
    const spot = [];
    const kind = [];
    for (let i = 0; i < n; i++) {
      // an even scatter (golden ratio) looks more natural than pure chance
      const [a, b] = [(i * 0.754877666) % 1, (i * 0.569840291) % 1];
      const w = 260 + 260 * ((i * 0.618034) % 1);
      spot.push(a * 2600, 150 + 260 * ((i * 0.381966) % 1), b * 2600, w);
      kind.push(i % 4, (i + 0.5) / n, i % 3 ? 1 : -1);
    }
    g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(spot), 4));
    g.setAttribute('kind', new T.InstancedBufferAttribute(new Float32Array(kind), 3));
    g.instanceCount = n;
    const map = { value: cloudAtlas() };
    const mat = (asId) => new T.ShaderMaterial({
      uniforms: { ...this.u, map, asId: { value: asId }, weight: { value: 0.45 } },
      vertexShader: S.CLOUD_VERT, fragmentShader: S.CLOUD_FRAG, side: T.DoubleSide,
      transparent: !asId, depthWrite: !!asId, blending: asId ? T.NoBlending : T.NormalBlending,
    });
    this.clouds = new T.Mesh(g, mat(0));
    this.clouds.userData = { flat: this.clouds.material, idMat: mat(1) };
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -5;
    this.scene.add(this.clouds);
  }

  #falling() {
    const n = 2600;
    const g = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
    g.setAttribute('seed', new T.InstancedBufferAttribute(new Float32Array(n * 4).map(() => Math.random()), 4));
    g.instanceCount = n;
    this.fallU = {
      offset: { value: this.#fall }, velocity: { value: new T.Vector3(0, -9, 0) }, amount: { value: 0 }, snow: { value: 0 },
      streak: { value: 0.05 }, size: { value: 0.02 }, time: this.u.time, color: { value: color('#fff') }, opacity: { value: 0.5 }, hard: { value: 0 },
    };
    this.falling = new T.Mesh(g, new T.ShaderMaterial({ uniforms: this.fallU, vertexShader: S.FALL_VERT, fragmentShader: S.FALL_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide }));
    this.falling.frustumCulled = false;
    this.falling.renderOrder = 5;
    this.scene.add(this.falling);
  }

  #bolt() {
    this.bolt = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color: '#f4f4ff', side: T.DoubleSide, transparent: true, depthWrite: false, fog: false }));
    this.bolt.frustumCulled = false;
    this.bolt.renderOrder = -4;
    this.bolt.visible = false;
    this.scene.add(this.bolt);
  }

  /** Lightning somewhere ahead of you. */
  strike(heading = this.heading ?? 0) {
    const a = (heading + (Math.random() - 0.5) * 30) * RAD;
    const dist = 620;
    const side = new T.Vector3(Math.cos(a), 0, Math.sin(a));
    const foot = new T.Vector3(Math.sin(a) * dist, 0, -Math.cos(a) * dist);
    const pos = [];
    const ribbon = (x, y, end, width, jag) => {
      while (y > end) {
        const ny = y - 14 - Math.random() * 22;
        const nx = x + (Math.random() - 0.5) * jag;
        const w = width * (0.6 + Math.random() * 0.6);
        const p = (px, py) => pos.push(foot.x + side.x * px, py, foot.z + side.z * px);
        p(x - w, y); p(x + w, y); p(nx - w, ny);
        p(x + w, y); p(nx + w, ny); p(nx - w, ny);
        if (width > 1.5 && Math.random() < 0.28) ribbon(nx, ny, ny - 60 - Math.random() * 70, 0.9, 62);
        [x, y] = [nx, ny];
      }
    };
    ribbon(0, 430, 10, 2.4, 44);
    this.bolt.geometry.dispose();
    this.bolt.geometry = new T.BufferGeometry();
    this.bolt.geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    this.#boltAge = 0;
    this.onLightning?.(0.7 + Math.random() * 1.8);
  }

  #final() {
    const half = { type: T.HalfFloatType, depthBuffer: false };
    this.rtScene = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
    this.rtPixel = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    this.rtIds = new T.WebGLRenderTarget(4, 4, { minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    this.rtLines = new T.WebGLRenderTarget(4, 4, half);
    this.rtGlow = [0, 1, 2, 3].map(() => new T.WebGLRenderTarget(4, 4, half));
    this.finalU = {
      scene: { value: null }, ids: { value: this.rtIds.texture }, glowA: { value: this.rtGlow[1].texture }, glowB: { value: this.rtGlow[3].texture },
      size: { value: new T.Vector2() }, px: { value: 1 }, style: { value: 0 }, inks: { value: Array.from({ length: 12 }, () => color('#fff')) },
      paper: { value: color('#fff') }, lineWidth: { value: 1 }, black: { value: 0 }, hatch: { value: [0, 0, 0, 0, 0] }, horizonY: { value: 0 }, finalPass: { value: 1 },
    };
    const quad = (uniforms, fragmentShader) => {
      const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms, vertexShader: S.QUAD_VERT, fragmentShader, depthTest: false, depthWrite: false }));
      m.frustumCulled = false;
      return m;
    };
    this.finalQuad = quad(this.finalU, S.FINAL_FRAG);
    this.blurU = { tex: { value: null }, step1: { value: new T.Vector2() } };
    this.blurQuad = quad(this.blurU, S.BLUR_FRAG);
    this.flatCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  /* ---------- choices ---------- */

  resize() {
    this.w = this.canvas.clientWidth || innerWidth;
    this.h = this.canvas.clientHeight || innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2) * this.quality;
    this.dpr = dpr;
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(this.w, this.h, false);
    const [W, H] = [Math.round(this.w * dpr), Math.round(this.h * dpr)];
    this.full = [W, H];
    this.rtScene.setSize(W, H);
    this.rtLines.setSize(W, H);
    const cell = 3.4; // screen points per fat pixel
    this.small = [Math.round(this.w / cell), Math.round(this.h / cell)];
    this.rtPixel.setSize(...this.small);
    this.rtGlow.forEach((r, i) => r.setSize(Math.ceil(W / (i < 2 ? 3 : 8)), Math.ceil(H / (i < 2 ? 3 : 8))));
    this.#sizeIds();
  }

  #sizeIds() {
    this.rtIds.setSize(...(this.style === 'pixel' ? this.small : this.full));
  }

  /** env: { weather, cover, heavy, elevation, azimuth }, black: pure black background */
  setLook(style, colors, env, black) {
    this.style = style;
    this.black = black;
    const L = (this.look = computeLook(env));
    const st = STYLES[style];
    const u = this.u;
    const real = style === 'realistic';
    const lines = !!st.lines;
    const stripes = COLORS[colors].stripes.map(color);
    this.#sizeIds();

    for (const k of ['zenith', 'horizon', 'sunlight', 'cloudLit', 'cloudShade', 'sunDir', 'moonDir', 'lightDir']) u[k].value.copy(L[k]);
    u.fog.value = L.fog;
    u.cover.value = env.weather === 'fog' ? 0 : Math.pow(env.cover / 100, 1.15);
    Object.entries({ disc: L.disc, stars: L.stars, night: L.night, gray: L.gray, foggy: L.weather === 'fog' ? 1 : 0 })
      .forEach(([k, v]) => (this.skyU[k].value = v));
    this.skyU.mode.value = lines ? 2 : real ? 0 : 1;

    // plain-color light: a bright side and a shaded side
    const white = color('#fff');
    const lit = L.sunlight.clone().lerp(white, 0.55 * L.day).multiplyScalar(lerp(0.17, 1, L.day) * L.through);
    const shade = L.ambient.clone().multiplyScalar(lerp(0.3, 0.64, L.day) * L.through).lerp(lit, L.gray * 0.55 * L.day);
    const moonlight = color('#25304f').multiplyScalar(1 - L.day);
    shade.add(moonlight);
    lit.add(moonlight.multiplyScalar(1.6));
    u.lit.value.copy(lit);
    u.shade.value.copy(shade);
    u.bands.value = real ? 0 : 1;
    // the sock has a lamp on it at night, so its colors always read
    const floor = lerp(0.74, 0, L.day);
    this.sockU.lit.value.copy(lit).lerp(color('#ffefd2'), floor);
    this.sockU.shade.value.copy(shade).lerp(color('#77739a'), floor * 0.8);
    if (black) {
      u.fog.value = 0;
      u.lightDir.value.set(-0.5, 0.7, 0.45).normalize();
      for (const x of [u, this.sockU]) {
        x.lit.value.set('#ffffff');
        x.shade.value.set('#8d8fa6');
      }
    }
    this.sockU.lamp.value = black ? 0 : L.night;
    this.sockU.stripes.value.forEach((c, i) => c.copy(stripes[i]));

    // ground follows the weather
    const wet = L.rain ? 0.8 : 1;
    for (const m of [...this.field.far, ...this.field.near]) {
      const d = m.userData;
      m.visible = !black || !(this.field.far.includes(m) || d.mark);
      if (d.metal || d.beacon) continue;
      const isLand = d.haze > 0.15 && d.id <= 13;
      const base = color(d.base).multiplyScalar(d.ground ? wet : 1);
      if (L.snowGround && (d.ground || isLand || d.id === 3)) base.lerp(color('#eef2f6'), d.ground ? 0.92 : d.id === 3 ? 0.45 : 0.55);
      d.flat.uniforms.base.value.copy(base);
      if (d.ground) d.real.color.copy(base).multiplyScalar(L.snowGround ? 1 : 0.95);
    }
    this.sky.visible = !black;
    this.clouds.visible = !black && !real && u.cover.value > 0.02;

    // realistic lights
    this.gl.shadowMap.enabled = real;
    this.scene.fog = real && !black ? new T.FogExp2(L.horizon.clone(), L.fog) : null;
    if (black) {
      this.hemi.color.set('#cfd6e6');
      this.hemi.groundColor.set('#4a4c55');
      this.hemi.intensity = 1.1;
      this.sun.color.set('#fff');
      this.sun.intensity = 2.6;
      this.lamp.intensity = 0;
    } else {
      this.hemi.color.copy(L.ambient);
      this.hemi.groundColor.copy(L.ambient).multiply(color(L.snowGround ? '#dfe6ee' : '#8f9a6c'));
      this.hemi.intensity = lerp(1.5, 1.75, L.day) + L.gray * 0.9 * L.day * L.through;
      this.sun.color.copy(L.sunlight);
      this.sun.intensity = lerp(0.5, 3.4, L.day) * lerp(0.12, 1, L.direct);
      this.lamp.intensity = L.night * 17 + L.dusk * 4;
    }
    this.sun.position.copy(u.lightDir.value).multiplyScalar(26).add(this.sun.target.position);
    if (this.glowThrough) this.glowThrough.value = L.direct;
    this.shadowMat.uniforms.tint.value.copy(this.field.ground.userData.flat.uniforms.base.value).multiply(u.shade.value).multiplyScalar(0.92);
    const cartoonShadow = !real && !lines && !black && L.direct > 0.35 && L.fog < 0.01;
    this.shadows.forEach((s) => (s.visible = cartoonShadow));
    this.beads.visible = !black && !lines;
    this.beads.material.opacity = Math.max(L.night, L.dusk * 0.7, L.gray * (1 - L.bright) * 0.8) * (L.weather === 'fog' ? 0.1 : 1);
    this.beads.material.size = style === 'pixel' ? 1 : 2.4 * this.dpr;

    this.#inkFor(style, stripes, L, black);

    // rain and snow
    const f = this.fallU;
    this.falling.visible = !black && (L.rain > 0 || L.snow > 0);
    f.snow.value = L.snow ? 1 : 0;
    f.amount.value = L.snow || L.rain;
    f.hard.value = real ? 0 : 1;
    f.size.value = L.snow ? (style === 'pixel' ? 0.075 : 0.055) : (L.drizzle ? 0.010 : 0.014) * (style === 'pixel' ? 3 : lines ? 1.3 : 1);
    f.streak.value = L.drizzle ? 0.028 : 0.05;
    f.color.value.copy(L.snow ? color('#ffffff').multiplyScalar(lerp(0.55, 1, L.day)) : L.horizon.clone().lerp(white, 0.55));
    f.opacity.value = L.snow ? 0.95 : lines ? 0.8 : L.drizzle ? 0.4 : 0.5;
    this.fallSpeed = L.snow ? 1.3 : L.drizzle ? 5 : 9.5;
  }

  #inkFor(style, stripes, L, black) {
    const F = this.finalU;
    const inks = F.inks.value;
    const all = (h) => inks.forEach((c) => c.set(h));
    F.style.value = STYLES[style].n;
    F.black.value = black ? 1 : 0;
    F.paper.value.set('#000');
    F.lineWidth.value = 1.15;
    this.seams.value = 0;
    F.hatch.value = [0, 0, 0, 0, 0];
    if (style === 'cel') {
      all('#14151c');
      F.lineWidth.value = 1.25;
    } else if (style === 'outline') {
      // one flat sheet of the sky's own color, with whichever ink shows on it
      const paper = L.horizon.clone().lerp(L.zenith, 0.35);
      if (paper.r * 0.3 + paper.g * 0.59 + paper.b * 0.11 > 0.2) paper.lerp(color('#ffffff'), 0.35);
      if (black) paper.set('#000');
      F.paper.value.copy(paper);
      this.darkPaper = paper.r * 0.3 + paper.g * 0.59 + paper.b * 0.11 < 0.2;
      all(this.darkPaper ? '#f3f5f7' : '#10151d');
      F.lineWidth.value = 1.2;
    } else if (style === 'neon') {
      if (!black) F.paper.value.copy(L.zenith).multiplyScalar(0.016).add(color('#07051a'));
      const vivid = (c) => {
        const h = c.getHSL({});
        if (h.s < 0.45 || h.l > 0.9) return color(h.l < 0.25 ? '#7a5cff' : '#e8f4ff');
        return new T.Color().setHSL(h.h, 1, 0.55);
      };
      all('#e8f4ff');
      stripes.forEach((c, i) => inks[i].copy(vivid(c)));
      inks[5].copy(inks[0]);
      inks[6].set('#22d3ff');
      inks[7].set('#5b2bff');
      inks[8].set('#c23bff');
      inks[9].set('#1fb6ff');
      inks[10].set(L.snow ? '#dff3ff' : L.storm ? '#f3ecff' : L.rain ? '#4aa8ff' : L.night ? '#dfeaff' : '#ffc27a');
      F.lineWidth.value = 1.5;
    } else if (style === 'blueprint') {
      if (!black) F.paper.value.copy(color('#0f4a94')).lerp(color('#0a2c60'), L.night * 0.75 + L.gray * 0.25);
      all('#eef6ff');
      for (const i of [7, 8, 9]) inks[i].set('#b9d7f7');
      F.lineWidth.value = 0.95;
      this.seams.value = 8;
      const tones = stripes.map((c) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11);
      const varied = Math.max(...tones) - Math.min(...tones) > 0.05;
      F.hatch.value = tones.map((t, i) => (varied ? (stripes[0].equals(stripes[2]) ? +(t < 0.7) : +(i % 2 === 0)) : 0));
    }
  }

  /* ---------- every frame ---------- */

  /** wind: { speed (knots), dir (degrees it blows from) } */
  update(dt, heading, wind) {
    this.heading = heading;
    this.time += dt;
    const L = this.look;
    this.u.time.value = this.time % 1000;
    this.sock.step(dt, wind.speed, wind.dir);
    this.field.swivel.rotation.y = -this.sock.yaw;

    const to = (wind.dir + 180) * RAD;
    const v = wind.speed * MS;
    const [vx, vz] = [Math.sin(to) * v, -Math.cos(to) * v];
    // clouds ride the steadier wind above, so they never quite stop
    const cv = Math.max(v, 0.6) * 1.8;
    this.#drift.x += Math.sin(to) * cv * dt;
    this.#drift.y -= Math.cos(to) * cv * dt;
    this.skyU.drift.value.copy(this.#drift).multiplyScalar(-0.0016);

    const f = this.fallU;
    const sway = L.snow ? 0.8 : 0.75;
    f.velocity.value.set(vx * sway, -this.fallSpeed, vz * sway);
    this.#fall.addScaledVector(f.velocity.value, dt);
    this.#fall.set(this.#fall.x % 20, this.#fall.y % 14, this.#fall.z % 20);

    this.#storm(dt);
    this.#frame(dt, heading);
  }

  #storm(dt) {
    this.#boltAge += dt;
    if (this.look.storm && !this.black) {
      this.#nextBolt -= dt;
      if (this.#nextBolt <= 0) {
        this.#nextBolt = 5 + Math.random() * 9;
        this.strike();
      }
    }
    const a = this.#boltAge;
    // one bright flash and one softer echo, never a fast strobe
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1;
    this.#flash = this.black ? 0 : calm * (a < 0.09 ? 1 : a < 0.34 ? 0.35 : Math.max(0, 0.35 - (a - 0.34) * 0.9));
    this.u.flash.value = this.#flash * 0.6;
    this.bolt.visible = a < 0.38 && !this.black;
    this.bolt.material.opacity = a < 0.12 ? 1 : 0.75;
  }

  // Keep the whole sock in the open part of the screen. The camera only ever
  // slides (sideways, or back a little); it never turns away from your heading.
  #frame(dt, heading) {
    const s = this.#shown;
    const first = !s.focal;
    const ease = (rate) => (first ? 1 : 1 - Math.exp(-dt * rate));
    s.top = lerp(s.top, this.insets.top, ease(5));
    s.bottom = lerp(s.bottom, this.insets.bottom, ease(5));
    s.right = lerp(s.right, this.insets.right, ease(5));
    const h = this.h;
    const w = this.w - s.right; // the open part, when the panel sits beside it
    const room = Math.max(160, h - s.top - s.bottom);
    const focal = Math.min(1.42 * w, room * 1.15);
    const horizon = s.top + room * 0.80;

    const [fx, fz] = [Math.sin(heading * RAD), -Math.cos(heading * RAD)];
    let [lo, hi] = [-0.25, 0.25];
    const pts = this.sock.at;
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i].x * -fz + pts[i].z * fx;
      const r = this.sock.mouth * 1.15;
      lo = Math.min(lo, x - r);
      hi = Math.max(hi, x + r);
    }
    s.pan = lerp(s.pan, (lo + hi) / 2, ease(1.6));
    const [tx, ty] = [(w / 2 - 20) / focal, (horizon - s.top - 14) / focal];
    let need = 7.5;
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i].x * -fz + pts[i].z * fx;
      const ahead = pts[i].x * fx + pts[i].z * fz;
      const r = this.sock.mouth * 1.15;
      need = Math.max(need, (Math.abs(x - s.pan) + r) / tx - ahead, (pts[i].y + r - EYE) / ty - ahead);
    }
    need = Math.max(need, (Math.abs(s.pan) + 0.2) / tx, (this.sock.height + 0.85 - EYE) / ty);
    s.dist = lerp(s.dist, need, ease(need > s.dist ? 3 : 1));
    s.focal = focal;

    const c = this.camera;
    c.position.set(-fx * s.dist - fz * s.pan, EYE, -fz * s.dist + fx * s.pan);
    c.rotation.set(0, -heading * RAD, 0);
    // level camera with the lens shifted, so the pole stays upright on screen
    const n = c.near / focal;
    c.projectionMatrix.makePerspective((-w / 2) * n, (this.w - w / 2) * n, horizon * n, -(h - horizon) * n, c.near, c.far);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.updateMatrixWorld();
    this.sockU.lampDir.value.set(-fx * 0.8, 0.75, -fz * 0.8).normalize();
    this.horizon = horizon;
    this.lamp.position.set(-fx * 2.6, 0, -fz * 2.6).addScaledVector(this.sock.at[20], 0.6).setY(this.sock.height + 1.2);
  }

  /** Where a point in the world lands on screen, in points. */
  project(v) {
    const p = v.clone().project(this.camera);
    return { x: ((p.x + 1) / 2) * this.w, y: ((1 - p.y) / 2) * this.h };
  }

  render() {
    const { gl, scene, camera, finalU: F } = this;
    const real = this.style === 'realistic';
    const pixel = this.style === 'pixel';
    const solid = [...this.field.far, ...this.field.near, this.sockObj];
    const ids = !real;

    if (ids) {
      const hide = [this.sky, this.falling, this.bolt, this.beads, ...this.shadows].filter((o) => o.visible);
      const cloudsShown = this.clouds.visible;
      this.clouds.visible = cloudsShown && !!STYLES[this.style].lines;
      hide.forEach((o) => (o.visible = false));
      for (const m of [...solid, this.clouds]) m.material = m.userData.idMat;
      gl.setRenderTarget(this.rtIds);
      gl.setClearColor(0, 0);
      gl.clear();
      gl.render(scene, camera);
      hide.forEach((o) => (o.visible = true));
      this.clouds.visible = cloudsShown;
    }
    const lines = !!STYLES[this.style].lines;
    for (const m of solid) m.material = (real && m.userData.real) || m.userData.flat;
    this.clouds.material = this.clouds.userData.flat;
    const cloudsShown = this.clouds.visible;
    if (lines) this.clouds.visible = false;
    const rt = pixel ? this.rtPixel : this.rtScene;
    gl.setRenderTarget(rt);
    gl.setClearColor(0, 0);
    gl.clear();
    gl.render(scene, camera);
    this.clouds.visible = cloudsShown;

    const show = (quad, target) => {
      gl.setRenderTarget(target);
      gl.render(quad, this.flatCam);
    };
    F.scene.value = rt.texture;
    F.size.value.set(...(pixel ? this.small : this.full));
    F.px.value = this.dpr;
    F.finalPass.value = 1;
    if (this.style === 'neon') {
      F.finalPass.value = 0;
      show(this.finalQuad, this.rtLines);
      let from = this.rtLines;
      this.rtGlow.forEach((to, i) => {
        this.blurU.tex.value = from.texture;
        this.blurU.step1.value.set(i % 2 ? 0 : 1 / to.width, i % 2 ? 1 / to.height : 0);
        show(this.blurQuad, to);
        from = to;
      });
      F.finalPass.value = 1;
    }
    show(this.finalQuad, null);
  }
}
