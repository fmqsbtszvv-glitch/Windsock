// Everything standing on the ground. Each mesh carries userData:
//   id     which object it is, for line drawing (1-255)
//   ink    which line color it uses (see styles.js)
//   weight how strong its lines are, 0-1
//   base   its plain color
//   haze   how far it fades into the horizon

import * as T from '../vendor/three.min.js';

const TAU = Math.PI * 2;

function noise(seed) {
  // smooth noise around a circle, so rings of hills join up
  const p = Array.from({ length: 9 }, (_, i) => Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453 % TAU);
  return (a, octaves) => octaves.reduce((sum, [f, w], i) => sum + w * Math.sin(a * f + p[i % 9]), 0);
}

/** A ring of land with a wavy top edge, seen from the middle. */
function ring(radius, heightAt, steps = 720) {
  const pos = [];
  const index = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * TAU;
    const [x, z] = [Math.sin(a) * radius, -Math.cos(a) * radius];
    pos.push(x, -4, z, x, Math.max(-3, heightAt(a)), z);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function flat(w, d) {
  return new T.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
}

export function buildAirfield(sock) {
  const world = new T.Group();
  const far = [];
  const near = [];
  let id = 10;
  const add = (list, geo, opts, parent = world) => {
    const m = new T.Mesh(geo);
    m.userData = { id: opts.id ?? id++, ink: 7, weight: 0.45, haze: 0, ...opts };
    if (opts.at) m.position.set(...opts.at);
    parent.add(m);
    list.push(m);
    return m;
  };

  /* land */
  const h1 = noise(1.7);
  const h2 = noise(4.2);
  const h3 = noise(8.8);
  add(far, ring(1500, (a) => 88 + h1(a, [[2, 34], [5, 22], [11, 9], [23, 4]])), { base: '#5b7d8a', haze: 0.62, weight: 0.3 });
  add(far, ring(950, (a) => 34 + h2(a, [[3, 17], [7, 10], [17, 4]])), { base: '#4f7a55', haze: 0.36, weight: 0.35 });
  const tree = (a) => {
    const crowns = Math.abs(Math.sin(a * 90 + 2 * Math.sin(a * 13))) * 4 + Math.abs(Math.sin(a * 217)) * 2;
    return Math.min(1, Math.max(0, h3(a, [[4, 1], [9, 0.8], [2, 0.7]]) + 0.55)) * (9 + crowns) - 1.5;
  };
  add(far, ring(430, tree, 2200), { base: '#2f5a37', haze: 0.16, weight: 0.4 });
  const ground = add(far, new T.CircleGeometry(1600, 96).rotateX(-Math.PI / 2), { id: 2, base: '#74a048', weight: 0.5, ground: true });

  /* runway 09/27, north of the windsock */
  const strip = new T.Group();
  strip.position.set(0, 0, -95);
  world.add(strip);
  add(far, flat(1500, 34), { id: 3, base: '#5d646b', ink: 9, at: [0, 0.06, 0] }, strip);
  const paint = { id: 4, base: '#f2f2ec', ink: 9, weight: 0.4 };
  const dashes = [];
  for (let x = -720; x <= 720; x += 48) dashes.push([x, 0, 26, 1.1]);
  for (const x of [-735, 735]) for (let k = -5; k <= 5; k++) if (k) dashes.push([x, k * 2.8, 30, 1.5]);
  for (const [x, z, w, d] of dashes) add(far, flat(w, d), { ...paint, at: [x, 0.12, z] }, strip);
  // taxiway toward the hangars
  add(far, flat(12, 210), { id: 3, base: '#5d646b', ink: 9, at: [150, 0.05, 20] });

  /* tower and hangars, so there is something to turn past */
  const site = (bearing, dist, turn = 0) => {
    const g = new T.Group();
    const a = (bearing * Math.PI) / 180;
    g.position.set(Math.sin(a) * dist, 0, -Math.cos(a) * dist);
    g.rotation.y = -a + turn;
    world.add(g);
    return g;
  };
  const hangar = (parent, x, w, h, d) => {
    const s = new T.Shape();
    s.moveTo(-w / 2, 0).lineTo(-w / 2, h * 0.62);
    s.quadraticCurveTo(0, h * 1.35, w / 2, h * 0.62);
    s.lineTo(w / 2, 0);
    const geo = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 14 });
    add(far, geo, { base: '#c9d0d3', haze: 0.12, at: [x, 0, 0] }, parent);
    add(far, new T.PlaneGeometry(w * 0.74, h * 0.55), { base: '#6d7c86', haze: 0.12, at: [x, h * 0.275, d + 0.2] }, parent);
  };
  const east = site(118, 150);
  hangar(east, -17, 28, 13, 26);
  hangar(east, 17, 28, 13, 26);
  const west = site(236, 170, 0.3);
  hangar(west, 0, 34, 15, 26);
  const tower = site(52, 210);
  add(far, new T.CylinderGeometry(3, 4, 24, 14), { base: '#dfe2df', haze: 0.16, at: [0, 12, 0] }, tower);
  add(far, new T.CylinderGeometry(6.4, 4.6, 5, 8), { base: '#46606e', haze: 0.12, at: [0, 26.5, 0] }, tower);
  add(far, new T.CylinderGeometry(7, 7, 1.1, 8), { base: '#e9ebe8', haze: 0.12, at: [0, 29.5, 0] }, tower);
  add(far, new T.CylinderGeometry(0.2, 0.2, 7, 5), { base: '#d0453a', haze: 0.12, at: [0, 33.5, 0] }, tower);

  /* the ring of white panels pilots look for around a windsock */
  const N = 14;
  for (let i = 0; i < N; i++) {
    const g = new T.RingGeometry(5.1, 5.65, 10, 1, (i / N) * TAU, (TAU / N) * 0.62).rotateX(-Math.PI / 2);
    add(near, g, { id: 5, base: '#f4f3ec', ink: 9, weight: 0.5, at: [0, 0.025, 0], mark: true });
  }

  /* pole */
  const H = sock.height;
  const pole = { id: 6, ink: 6, weight: 0.85, base: '#dfe4e6', metal: true };
  add(near, new T.CylinderGeometry(0.62, 0.7, 0.16, 40), { id: 7, ink: 6, weight: 0.7, base: '#b9bab4', at: [0, 0.08, 0] });
  add(near, new T.CylinderGeometry(0.055, 0.095, H, 20), { ...pole, at: [0, H / 2, 0] });
  add(near, new T.CylinderGeometry(0.13, 0.13, 0.5, 20), { ...pole, id: 8, at: [0, 0.4, 0] });
  add(near, new T.SphereGeometry(0.085, 18, 12), { ...pole, id: 9, base: '#e2382c', beacon: true, at: [0, H + 0.62, 0] });

  /* the part that turns: collar, arms and the two hoops that hold the mouth open */
  const swivel = new T.Group();
  swivel.position.y = H;
  world.add(swivel);
  const frame = { ...pole, id: 8, base: '#c9d0d4' };
  add(near, new T.CylinderGeometry(0.085, 0.085, 1.02, 18), { ...frame, at: [0, 0.03, 0] }, swivel);
  const bar = (a, b, r = 0.017) => {
    const [p, q] = [new T.Vector3(...a), new T.Vector3(...b)];
    const m = add(near, new T.CylinderGeometry(r, r, p.distanceTo(q), 8), frame, swivel);
    m.position.copy(p).add(q).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), q.sub(p).normalize());
  };
  const [R, A] = [sock.mouth, sock.arm];
  bar([0, 0.42, 0], [0, R, -A]);
  bar([0, -0.42, 0], [0, -R, -A]);
  bar([0, 0.1, 0], [R, 0, -A]);
  bar([0, 0.1, 0], [-R, 0, -A]);
  add(near, new T.TorusGeometry(R + 0.005, 0.024, 10, 56), { ...frame, at: [0, 0, -A] }, swivel);

  /* runway lights */
  const lights = [];
  for (let x = -720; x <= 720; x += 40) for (const z of [-114, -76]) lights.push(x, 0.7, z);
  const lg = new T.BufferGeometry();
  lg.setAttribute('position', new T.Float32BufferAttribute(lights, 3));

  return { world, far, near, swivel, ground, lights: lg };
}
