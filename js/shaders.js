// Shader source for the sky, flat-colored objects, line drawing and the final
// picture. Kept apart from world.js so that file stays about behavior.

export const NOISE = /* glsl */ `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    a *= 0.5;
  }
  return s;
}`;

/* ---------- sky ---------- */

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

// mode 0 = realistic, 1 = flat bands, 2 = one flat tone (line styles)
export const SKY_FRAG = /* glsl */ `
uniform int mode;
uniform vec3 zenith, horizon, sunlight, cloudLit, cloudShade, sunDir, moonDir, lightDir, line;
uniform float cover, disc, stars, night, flash, foggy, time, gray, lineFlat;
uniform vec2 drift;
varying vec3 vDir;
${NOISE}

float starField(vec3 d) {
  float el = asin(clamp(d.y, -1.0, 1.0));
  float rows = 46.0;
  float row = floor(el * rows);
  float cols = max(6.0, floor(290.0 * cos(row / rows)));
  float az = (atan(d.x, -d.z) / 6.2831853 + 0.5) * cols;
  vec2 cell = vec2(floor(az), row);
  float r = hash(cell + 3.7);
  if (r < 0.80) return 0.0;
  vec2 at = vec2(hash(cell + 9.1), hash(cell + 21.3)) * 0.6 + 0.2;
  vec2 off = vec2(fract(az) - at.x, fract(el * rows) - at.y);
  float size = mix(0.05, 0.13, (r - 0.80) * 5.0);
  float twinkle = 0.75 + 0.25 * sin(time * (1.0 + 2.0 * at.x) + r * 90.0);
  return smoothstep(size, size * 0.35, length(off)) * twinkle * mix(0.45, 1.0, (r - 0.80) * 5.0);
}

void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  float s = max(dot(d, sunDir), 0.0);
  float m = max(dot(d, moonDir), 0.0);

  if (mode == 2) {
    vec3 col = line;
    float ringS = smoothstep(0.0036, 0.0018, abs(acos(min(s, 1.0)) - 0.080)) * disc * step(-0.03, sunDir.y);
    float ringM = smoothstep(0.0036, 0.0018, abs(acos(min(m, 1.0)) - 0.066)) * disc * night;
    float a = max(max(ringS, ringM), starField(d) * stars);
    // hand the line amount to the final pass in alpha
    gl_FragColor = vec4(col, a);
    return;
  }

  float h = pow(up, 0.55);
  if (mode == 1) h = (floor(h * 9.0) + smoothstep(0.42, 0.58, fract(h * 9.0))) / 9.0;
  vec3 col = mix(horizon, zenith, clamp(h * 1.12, 0.0, 1.0));

  // glow around the sun, strongest when it is low
  float low = 1.0 - smoothstep(0.0, 0.45, abs(sunDir.y));
  float glow = pow(s, 5.0) * 0.35 * low + pow(s, 40.0) * 0.3;
  if (mode == 1) glow = (step(0.90, s) * 0.10 + step(0.965, s) * 0.12) * (0.4 + low);
  float vis = (1.0 - gray) * smoothstep(-0.16, 0.02, sunDir.y);
  col = mix(col, sunlight, clamp(glow * vis, 0.0, 1.0));

  col += starField(d) * stars * smoothstep(0.02, 0.2, d.y);
  float sd = mode == 1 ? step(0.9966, s) : smoothstep(0.99925, 0.9995, s);
  col = mix(col, mode == 1 ? mix(vec3(1.0, 0.97, 0.86), sunlight, low * 0.5) : sunlight * 4.0, sd * disc * step(-0.03, sunDir.y));
  float md = mode == 1 ? step(0.9972, m) : smoothstep(0.99955, 0.9997, m);
  float bite = mode == 1 ? 0.0 : 0.25 * vnoise(d.xy * 260.0);
  col = mix(col, vec3(0.93, 0.94, 0.88) * (1.0 - bite), md * disc * night);
  if (mode == 0) col += vec3(0.5, 0.6, 0.8) * pow(m, 90.0) * 0.12 * disc * night;

  if (mode == 0 && d.y > 0.005) {
    vec2 p = d.xz / (d.y + 0.09) * 0.62 + drift;
    float n = fbm(p) * 0.72 + fbm(p * 2.7 + 11.0) * 0.28;
    float t = mix(0.80, 0.20, pow(cover, 0.75));
    float dens = smoothstep(t, t + 0.20, n);
    vec2 sun2 = lightDir.xz / (abs(lightDir.y) + 0.35) * 0.09;
    float n2 = fbm(p + sun2) * 0.72 + fbm((p + sun2) * 2.7 + 11.0) * 0.28;
    float lit = clamp(0.62 + (n - n2) * 5.0 - dens * 0.22 * (1.0 - gray), 0.0, 1.0);
    vec3 cl = mix(cloudShade, cloudLit, lit);
    cl += sunlight * pow(s, 8.0) * 0.35 * (1.0 - gray) * (1.0 - dens * 0.6) * (1.0 - night);
    float fade = smoothstep(0.0, 0.16, d.y);
    col = mix(col, cl, dens * fade * (0.96 - 0.5 * foggy) * (1.0 - foggy * 0.9));
  }

  if (foggy > 0.0) {
    float bank = vnoise(vec2(atan(d.x, -d.z) * 5.0, d.y * 9.0) + drift * 3.0);
    col = mix(col, horizon * (0.94 + 0.12 * bank), 1.0 - smoothstep(0.1, 0.9, d.y) * 0.8);
  }
  col += vec3(0.72, 0.78, 1.0) * flash * (0.35 + 0.65 * up);
  gl_FragColor = vec4(col, 0.0);
}`;

/* ---------- plain objects ---------- */

export const FLAT_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FOG = /* glsl */ `
float fogAt(float dist, vec3 w) {
  float k = fog * dist;
  if (fog > 0.01) k *= 0.8 + 0.4 * (0.5 + 0.5 * sin(w.x * 0.05 + time * 0.3) * sin(w.z * 0.07 - time * 0.2));
  return 1.0 - exp(-k * k);
}`;

export const FLAT_FRAG = /* glsl */ `
uniform vec3 base, lit, shade, horizon, lightDir;
uniform float haze, fog, bands, relief, time, flash;
varying vec3 vN;
varying vec3 vW;
${FOG}
void main() {
  float l = dot(normalize(vN), lightDir) * 0.5 + 0.5;
  if (bands > 0.5) l = l > 0.62 ? 1.0 : l > 0.4 ? 0.5 : 0.0;
  vec3 col = base * mix(shade, lit, mix(1.0, l, relief));
  col = mix(col, horizon, max(haze, fogAt(distance(cameraPosition, vW), vW)));
  col += base * vec3(0.6, 0.66, 0.85) * flash;
  gl_FragColor = vec4(col, 0.0);
}`;

export const SOCK_FRAG = /* glsl */ `
uniform vec3 stripes[5];
uniform vec3 lit, shade, horizon, lightDir, lampDir;
uniform float fog, time, flash, lamp;
varying vec3 vN;
varying vec3 vW;
varying vec2 vUv;
${FOG}
void main() {
  int i = int(clamp(floor(vUv.y * 5.0), 0.0, 4.0));
  vec3 base = stripes[i];
  vec3 n = normalize(vN);
  float l = dot(n, normalize(mix(lightDir, lampDir, lamp))) * 0.5 + 0.5;
  l = l > 0.60 ? 1.0 : l > 0.34 ? 0.45 : 0.0;
  vec3 col = base * (gl_FrontFacing ? mix(shade, lit, l) : shade * 0.5);
  col = mix(col, horizon, fogAt(distance(cameraPosition, vW), vW));
  col += base * flash * 0.5;
  gl_FragColor = vec4(col, 0.0);
}`;

/* ---------- object ids, for drawing lines around things ---------- */

export const ID_FRAG = /* glsl */ `
uniform float id, weight, ink;
void main() { gl_FragColor = vec4(id / 255.0, 0.0, weight, ink / 15.0); }`;

export const SOCK_ID_FRAG = /* glsl */ `
uniform float seams;
varying vec2 vUv;
void main() {
  float s = clamp(floor(vUv.y * 5.0), 0.0, 4.0);
  float part = s * 16.0 + (seams > 0.5 ? mod(floor(vUv.x * seams), 8.0) : 0.0);
  float ink = s;
  if (!gl_FrontFacing) { part = 200.0; ink = 5.0; }
  gl_FragColor = vec4(1.0 / 255.0, part / 255.0, 1.0, ink / 15.0);
}`;

/* ---------- drawn clouds ---------- */

export const CLOUD_VERT = /* glsl */ `
attribute vec4 spot;   // x, height, z, width
attribute vec3 kind;   // picture, rank, flip
uniform vec2 drift;
uniform float cover;
varying vec2 vUv;
varying float vFade;
varying float vId;
void main() {
  float span = 2600.0;
  vec2 xz = mod(spot.xz + drift - cameraPosition.xz + span * 0.5, span) - span * 0.5;
  float dist = length(xz);
  vec3 mid = vec3(cameraPosition.x + xz.x, spot.y, cameraPosition.z + xz.y);
  vec2 q = position.xy * vec2(spot.w * kind.z, spot.w * 0.5);
  vec3 side = normalize(cross(vec3(0, 1, 0), vec3(-xz.x, 0.0, -xz.y)));
  vec3 w = mid + side * q.x + vec3(0, 1, 0) * q.y;
  vUv = vec2((uv.x + kind.x) / 4.0, uv.y);
  float el = spot.y / max(dist, 1.0);
  vFade = smoothstep(1290.0, 1020.0, dist) * smoothstep(1.25, 1.0, el) * step(kind.y, cover);
  vId = 60.0 + floor(kind.y * 180.0);
  gl_Position = vFade <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const CLOUD_FRAG = /* glsl */ `
uniform sampler2D map;
uniform vec3 cloudLit, cloudShade;
uniform float flash, asId, weight;
varying vec2 vUv;
varying float vFade;
varying float vId;
void main() {
  vec4 t = texture2D(map, vUv);
  if (asId > 0.5) {
    if (t.a < 0.5 || vFade < 0.35) discard;
    gl_FragColor = vec4(vId / 255.0, 0.0, weight, 8.0 / 15.0);
    return;
  }
  gl_FragColor = vec4(mix(cloudShade, cloudLit, t.r) + vec3(0.5, 0.55, 0.7) * flash, t.a * vFade);
}`;

/* ---------- rain and snow ---------- */

export const FALL_VERT = /* glsl */ `
attribute vec4 seed;
uniform vec3 offset, velocity;
uniform float amount, snow, streak, time, size;
varying vec2 vP;
varying float vA;
void main() {
  vec3 box = vec3(20.0, 14.0, 20.0);
  vec3 p = seed.xyz * box + offset;
  if (snow > 0.5) p.xz += vec2(sin(time * 1.1 + seed.w * 60.0), cos(time * 0.9 + seed.w * 47.0)) * 0.45;
  vec3 c = vec3(cameraPosition.x, 7.0, cameraPosition.z);
  p = mod(p - c + box * 0.5, box) - box * 0.5 + c;
  vec3 view = p - cameraPosition;
  float dist = length(view);
  vec3 along = snow > 0.5 ? vec3(0, 1, 0) : normalize(velocity);
  vec3 side = normalize(cross(along, view));
  if (snow > 0.5) along = normalize(cross(view, side));
  float w = size * (0.6 + 0.8 * seed.w) * (snow > 0.5 ? 1.0 : 0.5 + dist * 0.07);
  float len = snow > 0.5 ? w : length(velocity) * streak;
  p += side * position.x * w + along * position.y * len;
  vP = position.xy * 2.0;
  vA = smoothstep(1.2, 3.0, dist) * smoothstep(10.0, 7.5, dist) * step(fract(seed.w * 91.7), amount) * step(0.0, p.y);
  gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

export const FALL_FRAG = /* glsl */ `
uniform vec3 color;
uniform float snow, opacity, hard;
varying vec2 vP;
varying float vA;
void main() {
  float a = 1.0;
  if (snow > 0.5) a = hard > 0.5 ? step(length(vP), 0.8) : smoothstep(1.0, 0.2, length(vP));
  else a = (1.0 - abs(vP.x)) * smoothstep(1.0, 0.5, abs(vP.y)) * 1.4;
  gl_FragColor = vec4(color, min(a, 1.0) * vA * opacity);
}`;

/* ---------- final picture ---------- */

export const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const BLUR_FRAG = /* glsl */ `
uniform sampler2D tex;
uniform vec2 step1;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tex, vUv).rgb * 0.1964;
  c += (texture2D(tex, vUv + step1 * 1.411).rgb + texture2D(tex, vUv - step1 * 1.411).rgb) * 0.2969;
  c += (texture2D(tex, vUv + step1 * 3.294).rgb + texture2D(tex, vUv - step1 * 3.294).rgb) * 0.0945;
  c += (texture2D(tex, vUv + step1 * 5.176).rgb + texture2D(tex, vUv - step1 * 5.176).rgb) * 0.0104;
  gl_FragColor = vec4(c, 1.0);
}`;

// style: 0 cel, 1 realistic, 2 outline, 3 neon, 4 pixel, 5 blueprint
export const FINAL_FRAG = /* glsl */ `
#include <common>
uniform sampler2D scene, ids, glowA, glowB;
uniform vec2 size;        // of the scene texture, in pixels
uniform float px;         // scene pixels per screen point
uniform int style;
uniform vec3 inks[12];
uniform vec3 paper;
uniform float lineWidth, black, hatch[5], horizonY, finalPass;
varying vec2 vUv;
${NOISE}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 toneMap(vec3 c) {          // Khronos neutral: keeps paint colors true
  float x = min(c.r, min(c.g, c.b));
  float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= off;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float d = 0.24;
  float np = 1.0 - d * d / (peak + d - 0.76);
  c *= np / peak;
  return mix(c, vec3(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0));
}

// How much of a line passes through here, and in which ink.
float strength; // of the object the line belongs to
vec4 lines(vec2 uv, float radius) {
  vec4 mid = texture2D(ids, uv);
  float diff = 0.0;
  vec4 best = mid;
  for (int i = 0; i < 16; i++) {
    float a = (float(i) + 0.5) * 0.39269908;
    vec4 s = texture2D(ids, uv + vec2(cos(a), sin(a)) * radius / size);
    if (abs(s.r - mid.r) + abs(s.g - mid.g) > 0.002) {
      diff += 1.0;
      if (s.b > best.b) best = s;
    }
  }
  float amount = smoothstep(0.5, 5.0, diff) * best.b;
  strength = best.b;
  int ink = int(best.a * 15.0 + 0.5);
  vec3 c = inks[0];
  for (int i = 0; i < 12; i++) if (i == ink) c = inks[i];
  return vec4(c, amount);
}

void main() {
  vec2 uv = vUv;
  vec4 src = texture2D(scene, uv);
  vec3 col = src.rgb;

  if (style == 4) {
    vec2 cell = floor(uv * size);
    uv = (cell + 0.5) / size;
    col = texture2D(scene, uv).rgb;
    vec4 mid = texture2D(ids, uv);
    float edge = 0.0;
    if (mid.b < 0.8) {
      for (int i = 0; i < 4; i++) {
        vec2 o = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1);
        if (texture2D(ids, uv + o / size).b > 0.8) edge = 1.0;
      }
    }
    vec3 s = toSrgb(col);
    float g = dot(s, vec3(0.3, 0.59, 0.11));
    s = clamp(mix(vec3(g), s, 1.18), 0.0, 1.0);
    int x = int(mod(cell.x, 4.0)), y = int(mod(cell.y, 4.0));
    int b = (x ^ y) & 1; int b2 = ((x ^ y) >> 1) & 1;
    float bayer = (float(b * 8 + (y & 1) * 4 + b2 * 2 + ((y >> 1) & 1)) + 0.5) / 16.0 - 0.5;
    float sock = step(0.99, mid.b);
    s = floor(s * 11.0 + 0.5 + bayer * mix(0.55, 0.1, sock)) / 11.0;
    s = mix(s, vec3(0.07, 0.07, 0.12) + 0.16 * black, edge);
    gl_FragColor = vec4(s, 1.0);
    return;
  }

  if (style == 1) {
    vec3 s = toSrgb(toneMap(col));
    gl_FragColor = vec4(s + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
    return;
  }

  vec4 id = texture2D(ids, uv);
  vec4 ln = lines(uv, lineWidth * px);

  if (style == 0) {
    ln.a *= step(0.8, strength);
    col = mix(col, ln.rgb, ln.a);
    gl_FragColor = vec4(toSrgb(col), 1.0);
    return;
  }

  // Line styles. Rain, snow, lightning, stars and the sun arrive in alpha.
  vec3 bg = paper;
  float onSky = step(id.r, 0.001);
  if (style == 5 && black < 0.5) {
    vec2 pt = uv * size / px;
    vec2 g1 = abs(fract(pt / 14.0) - 0.5) * 14.0;
    vec2 g2 = abs(fract(pt / 70.0) - 0.5) * 70.0;
    float minor = max(smoothstep(6.4, 7.0, g1.x), smoothstep(6.4, 7.0, g1.y));
    float major = max(smoothstep(34.2, 34.9, g2.x), smoothstep(34.2, 34.9, g2.y));
    bg *= 0.93 + 0.12 * vnoise(pt * 0.012) + 0.03 * hash(floor(pt * 2.0));
    bg += vec3(0.10, 0.20, 0.32) * (minor * 0.16 + major * 0.30);
  }
  float extra = src.a;
  if (id.r > 0.001) extra *= 0.6;
  col = mix(bg, inks[10], clamp(extra, 0.0, 1.0));

  if (style == 5 && abs(id.r - 1.0 / 255.0) < 0.001 && id.g < 0.7) {
    int s = int(floor(id.g * 255.0 / 16.0 + 0.01));
    float on = 0.0;
    for (int i = 0; i < 5; i++) if (i == s) on = hatch[i];
    vec2 pt = uv * size / px;
    float d = abs(fract((pt.x + pt.y) / 6.0) - 0.5) * 6.0;
    col = mix(col, inks[0], on * 0.55 * smoothstep(2.3, 2.9, d));
  }

  if (style == 3) {
    float sock = step(0.99, id.b);
    if (sock > 0.5) col = inks[int(id.a * 15.0 + 0.5)] * 0.07;
    // bright core inside a colored tube
    vec4 core = lines(uv, lineWidth * px * 0.55);
    col = mix(col, ln.rgb, ln.a);
    col = mix(col, mix(ln.rgb, vec3(1.0), 0.38), core.a * step(0.8, strength));
    if (finalPass > 0.5) col += texture2D(glowA, uv).rgb * 0.85 + texture2D(glowB, uv).rgb * 1.0;
    else { gl_FragColor = vec4(col, 1.0); return; }
    col = col / (1.0 + max(max(col.r, col.g), col.b) * 0.12);
    gl_FragColor = vec4(toSrgb(col) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
    return;
  }

  col = mix(col, ln.rgb, ln.a);
  gl_FragColor = vec4(toSrgb(col), 1.0);
}`;
