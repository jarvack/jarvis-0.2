// The dashboard's 3D: the core on Home, the globe, the solar system, atoms and compounds. One WebGL renderer is shared
// and only the scene on screen is drawn, so the other tabs cost nothing.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

const CYAN = new THREE.Color('#6fdcff'), ICE = new THREE.Color('#eafaff'), BLUE = new THREE.Color('#1f8fd6'), AMBER = new THREE.Color('#ffc46b');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let renderer = null, active = null, raf = 0, last = 0, quality = true;

function setup() {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 0);
  renderer.domElement.className = 'gl';
  return renderer;
}
function size(v) {
  const w = v.el.clientWidth, h = v.el.clientHeight;
  if (!w || !h) return false;
  const dpr = quality ? Math.min(2, devicePixelRatio || 1) : 1;
  if (v.w !== w || v.h !== h || v.dpr !== dpr) { Object.assign(v, { w, h, dpr }); renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); v.camera.aspect = w / h; v.fit?.(w / h); v.camera.updateProjectionMatrix(); }
  return true;
}
function loop(t) {
  raf = requestAnimationFrame(loop);
  if (!active || document.hidden) return;
  // With effects off, half the frames: enough to turn a globe, and half the work.
  if (!quality && t - last < 30) return;
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
  if (!size(active)) return;
  active.frame(calm.matches ? 0 : dt, t / 1000); active.controls?.update();
  renderer.render(active.scene, active.camera);
}
/** Shows a scene in an element (null: none). Throws where there's no WebGL; the page then says so. */
export function show(view) {
  if (active === view) return;
  active = view;
  if (!view) { cancelAnimationFrame(raf); raf = 0; return; }
  setup(); view.w = 0; view.el.prepend(renderer.domElement);
  if (view.controls === undefined && view.orbit) { view.controls = new OrbitControls(view.camera, view.el); Object.assign(view.controls, { enableDamping: true, dampingFactor: 0.06, enablePan: false, rotateSpeed: 0.6 }, view.orbit); }
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
}
export const setQuality = (on) => { quality = on; if (active) active.w = 0; };

// ---------- shared pieces ----------
const texture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
let glowTex = null;
const glow = (color, scale, opacity = 1) => {
  glowTex ??= texture(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.55)'); g.addColorStop(0.5, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity }));
  s.scale.setScalar(scale); return s;
};
export function label(text, { size: px = 34, color = '#cfefff', scale = 0.0042 } = {}) {
  const font = `600 ${px}px "Martian Mono", Consolas, monospace`, m = document.createElement('canvas').getContext('2d'); m.font = font;
  const w = Math.ceil(m.measureText(text).width) + 12, h = px + 14;
  const t = texture(w, h, (c) => { c.font = font; c.textBaseline = 'middle'; c.shadowColor = 'rgba(0,10,18,.9)'; c.shadowBlur = 6; c.fillStyle = color; c.fillText(text, 6, h / 2); });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false })); s.scale.set(w * scale, h * scale, 1); s.center.set(0, 0.5);
  return s;
}
const arcGeo = (r, from, len, n = 96) => new THREE.BufferGeometry().setFromPoints(Array.from({ length: n + 1 }, (_, i) => { const a = from + (len * i) / n; return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0); }));
const line = (geo, color, opacity) => new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
const band = (r, w, from, len, color, opacity) => new THREE.Mesh(new THREE.RingGeometry(r, r + w, 96, 1, from, len), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
/** Tells a click from a drag, and gives where it was, -1 to 1. */
function onTap(el, fn) {
  let at = null; const p = new THREE.Vector2();
  el.addEventListener('pointerdown', (e) => { at = e.target === renderer?.domElement ? [e.clientX, e.clientY] : null; }); // where it began: dragging takes the pointer over, so it can end elsewhere
  el.addEventListener('pointerup', (e) => { if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 5) { const b = el.getBoundingClientRect(); fn(p.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2)); } at = null; });
}

// ---------- the core ----------
export function core(el) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50), root = new THREE.Group(), N = 2600; scene.add(root); camera.position.z = 6.4;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996323; pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); seed[i] = Math.random(); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const uni = { t: { value: 0 }, e: { value: 0 }, th: { value: 0 }, px: { value: 1 }, hot: { value: new THREE.Color('#6fdcff') } };
  const swell = 'float swell(vec3 p,float t,float e){return sin(p.y*5.+t*1.7)*cos(p.x*4.-t*1.3)*.5+sin(p.z*7.+t*2.6)*.3*e+sin(p.x*11.+p.y*9.-t*5.)*.35*e;}';
  root.add(new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float t,e,th,px;attribute float seed;varying float v;${swell}void main(){float s=swell(position,t,e);vec3 p=position*(1.32-.16*th+(.035+.2*e)*s);vec4 m=modelViewMatrix*vec4(p,1.);v=smoothstep(-9.5,-6.4,m.z)*(.35+.65*seed)*(.7+.6*max(0.,s));gl_PointSize=px*(1.5+2.2*seed)*(7.4/-m.z);gl_Position=projectionMatrix*m;}`,
    fragmentShader: 'uniform vec3 hot;varying float v;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;gl_FragColor=vec4(mix(hot,vec3(.93,.98,1.),v*v),v*smoothstep(.5,.1,d));}' })));
  // The lattice inside it.
  const ico = new THREE.IcosahedronGeometry(1, 3), wire = new THREE.LineSegments(new THREE.WireframeGeometry(ico), new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float t,e,th;varying float z;${swell}void main(){vec3 p=position*(1.12-.14*th+(.03+.17*e)*swell(position,t,e));vec4 m=modelViewMatrix*vec4(p,1.);z=smoothstep(-9.1,-6.7,m.z);gl_Position=projectionMatrix*m;}`,
    fragmentShader: 'uniform vec3 hot;varying float z;void main(){gl_FragColor=vec4(hot,.04+.3*z);}' })); root.add(wire);
  const heart = [glow(BLUE, 4.6, 0.55), glow(CYAN, 1.9, 0.85), glow(ICE, 0.85, 1)]; heart.forEach((g) => scene.add(g));
  // Gimbal rings: real circles in space, each turning on its own axis.
  const rings = [[1.72, 0.035, 1.35, 0.12, 0.9], [1.86, 0.012, 1.05, -0.5, 0.5], [2.02, 0.06, 0.2, 0.35, 0.8], [2.2, 0.01, 0, 0, 0.35]].map(([r, w, tx, ty, op], i) => {
    const g = new THREE.Group(); g.rotation.set(tx, ty, 0); const spin = new THREE.Group(); g.add(spin);
    const cuts = [[[0, 2.2], [2.6, 0.9], [3.9, 1.9]], [[0, Math.PI * 2]], [[0, 0.7], [1.0, 0.35], [2.1, 1.4], [4.2, 0.5], [5.2, 0.5]], [[0, Math.PI * 2]]][i];
    for (const [a, l] of cuts) spin.add(band(r, w, a, l, i === 2 ? BLUE : CYAN, op));
    if (i === 3) { const pts = []; for (let k = 0; k < 120; k++) { const a = (k / 120) * Math.PI * 2, o = k % 10 ? 0.045 : 0.1; pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0), new THREE.Vector3(Math.cos(a) * (r + o), Math.sin(a) * (r + o), 0)); } spin.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.55 }))); }
    scene.add(g); return { g, spin, base: g.rotation.clone(), v: [0.35, -0.5, 0.18, -0.06][i] };
  });
  let energy = 0.06, want = 0.06, thinking = 0, mode = 'idle', px = 0, py = 0;
  addEventListener('pointermove', (e) => { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; });
  return {
    el, scene, camera,
    /** mode: idle, listen, think, talk. level: how loud (0 to 1). */
    set(m, level) { mode = m; want = m === 'talk' || m === 'listen' ? Math.max(0.08, level) : 0.06; },
    fit(a) { camera.position.set(0, -0.32, a < 0.95 ? 7.9 * (0.95 / a) : 7.9); uni.px.value = Math.min(2, devicePixelRatio || 1); },
    frame(dt, t) {
      energy += (want - energy) * Math.min(1, dt * (want > energy ? 18 : 6)); thinking += ((mode === 'think' ? 1 : 0) - thinking) * Math.min(1, dt * 4);
      uni.t.value += dt * (1 + thinking * 2.5); uni.e.value = energy; uni.th.value = thinking; uni.hot.value.lerpColors(CYAN, AMBER, 0).lerp(ICE, energy * 0.35);
      root.rotation.y += dt * (0.18 + thinking * 1.2 + energy * 0.3); root.rotation.x = 0.25 + py * 0.35; root.rotation.z = -0.1;
      for (const r of rings) { r.spin.rotation.z += dt * r.v * (1 + thinking * 5 + energy); r.g.rotation.x = r.base.x + py * 0.5 + Math.sin(t * 0.3 + r.v * 9) * 0.05; r.g.rotation.y = r.base.y + px * 0.6; }
      heart[0].scale.setScalar(4.4 + energy * 1.6); heart[1].scale.setScalar(1.6 + energy * 1.5 + 0.06 * Math.sin(t * 1.6)); heart[2].scale.setScalar(0.7 + energy * 0.7);
    },
  };
}

// ---------- the globe ----------
const RAD = Math.PI / 180;
export const spot = (lon, lat, r = 1) => new THREE.Vector3(r * Math.cos(lat * RAD) * Math.sin(lon * RAD), r * Math.sin(lat * RAD), r * Math.cos(lat * RAD) * Math.cos(lon * RAD));
/** Where the sun is overhead right now: [longitude, latitude], good to about a degree. */
export function overhead(now = Date.now()) {
  const d = new Date(now), n = (now - Date.UTC(2000, 0, 1, 12)) / 864e5, g = (357.529 + 0.98560028 * n) * RAD, q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD, dec = Math.asin(Math.sin(e) * Math.sin(L)) / RAD, ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  let eot = (q - ra) % 360; if (eot > 180) eot -= 360; if (eot < -180) eot += 360;
  const h = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  let lon = -15 * (h - 12) - eot; lon = ((lon + 540) % 360) - 180;
  return [lon, dec];
}
const inside = (ring, x, y) => { let on = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { const yi = ring[i + 1], yj = ring[j + 1]; if (yi > y !== yj > y && x < ((ring[j] - ring[i]) * (y - yi)) / (yj - yi) + ring[i]) on = !on; } return on; };
export const countryAt = (data, lon, lat) => data.countries.find((c) => c.p.some((r) => inside(r, lon, lat))) ?? null;

export function globe(el, data, onPick) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50), world = new THREE.Group(); scene.add(world); camera.position.set(0, 0.9, 3.7);
  const sun = { value: new THREE.Vector3(1, 0, 0) }, px = { value: 1 };
  world.add(new THREE.Mesh(new THREE.SphereGeometry(0.985, 64, 48), new THREE.ShaderMaterial({ uniforms: { sun },
    vertexShader: 'varying vec3 n,w,e;void main(){w=normalize(position);n=normalize(normalMatrix*normal);vec4 m=modelViewMatrix*vec4(position,1.);e=normalize(-m.xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: 'uniform vec3 sun;varying vec3 n,w,e;void main(){float f=pow(1.-max(0.,dot(n,e)),3.);float day=smoothstep(-.15,.25,dot(w,sun));gl_FragColor=vec4(mix(vec3(.008,.025,.045),vec3(.02,.085,.14),day)+vec3(.12,.5,.75)*f*.85,1.);}' })));
  const N = data.dots.length / 2, p = new Float32Array(N * 3); for (let i = 0; i < N; i++) p.set(spot(data.dots[i * 2], data.dots[i * 2 + 1]).toArray(), i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  world.add(new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { sun, px }, transparent: true, depthWrite: false,
    vertexShader: 'uniform vec3 sun;uniform float px;varying float d;void main(){d=smoothstep(-.12,.2,dot(normalize(position),sun));vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=px*9./-m.z;gl_Position=projectionMatrix*m;}',
    fragmentShader: 'varying float d;void main(){float r=length(gl_PointCoord-.5);if(r>.5)discard;gl_FragColor=vec4(mix(vec3(.12,.36,.55),vec3(.5,.88,1.),d),(.45+.5*d)*smoothstep(.5,.25,r));}' })));
  const seg = []; for (const l of data.lines) for (let i = 0; i + 3 < l.length; i += 2) seg.push(spot(l[i], l[i + 1], 1.001), spot(l[i + 2], l[i + 3], 1.001));
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), new THREE.LineBasicMaterial({ color: '#58c6f2', transparent: true, opacity: 0.4 })));
  const grid = []; for (let lat = -60; lat <= 60; lat += 30) for (let k = 0; k < 72; k++) grid.push(spot(k * 5, lat, 1.0005), spot(k * 5 + 5, lat, 1.0005)); for (let lon = 0; lon < 360; lon += 30) for (let k = -16; k < 16; k++) grid.push(spot(lon, k * 5, 1.0005), spot(lon, k * 5 + 5, 1.0005));
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(grid), new THREE.LineBasicMaterial({ color: '#2f86b5', transparent: true, opacity: 0.14 })));
  for (const [n, lon, lat] of data.cities) { const d = glow(ICE, 0.045, 0.95); d.position.copy(spot(lon, lat, 1.006)); const t = label(n, { size: 26, scale: 0.0014 }); t.position.copy(spot(lon, lat, 1.03)); t.userData.at = spot(lon, lat); world.add(d, t); }
  const names = world.children.filter((c) => c.userData.at), full = new WeakMap();
  // Lettering keeps its size on the screen as the globe comes closer, so towns near each other stay readable.
  const fitText = (t, d) => { if (!full.has(t)) full.set(t, t.scale.clone()); t.scale.copy(full.get(t)).multiplyScalar(Math.min(1.1, Math.max(0.2, (d - 1) / 2.8))); };
  const taken = (at) => [...pins, ...(home ? [home] : [])].some((t) => t.position.clone().normalize().angleTo(at) < 0.045);
  // Outside the ball: an orbit ring that keeps still.
  const orbit = new THREE.Group(); orbit.add(band(1.28, 0.004, 0, Math.PI * 2, CYAN, 0.5), band(1.31, 0.022, 0.3, 1.1, CYAN, 0.7), band(1.31, 0.022, 3.4, 0.5, ICE, 0.7)); orbit.rotation.x = Math.PI / 2 - 0.2; scene.add(orbit);
  let pins = [], townKey = ''; let mark = null, home = null, target = null, idle = 0;
  const outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffffff' })); world.add(outline);
  const ray = new THREE.Raycaster(), ball = new THREE.Sphere(new THREE.Vector3(), 1), hit = new THREE.Vector3();
  const pick = (c) => { const s = []; for (const r of c?.p ?? []) for (let i = 0; i + 3 < r.length; i += 2) s.push(spot(r[i], r[i + 1], 1.004), spot(r[i + 2], r[i + 3], 1.004)); outline.geometry.dispose(); outline.geometry = new THREE.BufferGeometry().setFromPoints(s); };
  const view = {
    el, scene, camera, orbit: { minDistance: 1.6, maxDistance: 7 },
    fit(a) { px.value = Math.min(2, devicePixelRatio || 1); camera.fov = a < 1 ? 36 / a : 36; },
    /** Their town: a marker, and where the globe opens. */
    home(place) { if (home) world.remove(home); home = null; if (!place) return; home = new THREE.Group(); mark = glow(AMBER, 0.12); home.add(mark); const t = label(place.name.split(',')[0], { size: 28, scale: 0.0016, color: '#ffd9a0' }); t.position.set(0.02, 0.03, 0); home.add(t); home.position.copy(spot(place.lon, place.lat, 1.012)); world.add(home); view.go(place.lon, place.lat); },
    /** The other towns they follow: a pin each, with its temperature. */
    towns(list) {
      const k = JSON.stringify(list.map((p) => [p.name, p.weather?.now.temp])); if (k === townKey) return; townKey = k;
      for (const t of pins) world.remove(t); pins = list.map((p) => { const t = new THREE.Group(), l = label(`${p.name.split(',')[0]}${p.weather ? `  ${p.weather.now.temp}°` : ''}`, { size: 26, scale: 0.0014, color: '#c9f3ff' }); t.add(glow(CYAN, 0.1)); l.position.set(0.02, 0.028, 0); t.add(l); t.position.copy(spot(p.lon, p.lat, 1.012)); t.userData.id = `${p.lat},${p.lon}`; world.add(t); return t; });
    },
    go(lon, lat, near = null) { target = { dir: spot(lon, lat), dist: near }; idle = 0; },
    find(name) { const n = name.trim().toLowerCase(), c = data.countries.find((x) => x.n.toLowerCase() === n) ?? data.countries.find((x) => x.n.toLowerCase().includes(n) && n.length > 2); if (c) { pick(c); view.go(c.c[0], c.c[1], c.a > 0.1 ? 3.7 : 3); onPick?.(c); } return c ?? null; },
    frame(dt, t) {
      idle += dt; const [lo, la] = overhead(); sun.value.copy(spot(lo, la)); orbit.rotation.z += dt * 0.08;
      
      if (target) { const d = camera.position.length(), to = target.dir.clone(), dir = camera.position.clone().normalize(); dir.lerp(to, Math.min(1, dt * 3.2 || 1)).normalize(); camera.position.copy(dir.multiplyScalar(d + ((target.dist ?? d) - d) * Math.min(1, dt * 3 || 1))); if (dir.normalize().angleTo(to) < 0.01) target = null; }
      if (view.controls) { view.controls.autoRotate = !target && idle > 12; view.controls.autoRotateSpeed = -0.35; }
      const eye = camera.position.clone().normalize(), d = camera.position.length(); for (const n of names) { n.visible = d < 4.6 && n.userData.at.dot(eye) > 0.3 + 0.75 / d && !taken(n.userData.at); fitText(n, d); } for (const pin of [...pins, ...(home ? [home] : [])]) for (const c of pin.children) { if (c === mark) c.scale.setScalar((0.11 + 0.05 * (0.5 + 0.5 * Math.sin(t * 3))) * Math.min(1, (d - 1) / 2.4)); else fitText(c, d); if (c !== mark && c.position.x) c.position.set(0.02, 0.03, 0).multiplyScalar(Math.min(1, (d - 1) / 2.4)); } for (const t of pins) t.visible = t.position.clone().normalize().dot(eye) > 0.2 + 0.7 / d; if (home) home.visible = home.position.clone().normalize().dot(eye) > 0.2 + 0.7 / d;
    },
  };
  el.addEventListener('pointerdown', () => { target = null; idle = 0; });
  onTap(el, (p) => { ray.setFromCamera(p, camera);
    // A town, when the tap is on or right by one.
    const near = [...pins, ...(home ? [home] : [])].filter((t) => t.visible).map((t) => { const s = t.position.clone().project(camera); return [Math.hypot((s.x - p.x) * camera.aspect, s.y - p.y), t]; }).sort((a, b) => a[0] - b[0])[0]; if (near && near[0] < 0.06) { pick(null); onPick?.(null, 0, 0, near[1].userData.id ?? 'home'); return; } if (!ray.ray.intersectSphere(ball, hit)) return; const lat = Math.asin(hit.y) / RAD, lon = Math.atan2(hit.x, hit.z) / RAD, c = countryAt(data, lon, lat); pick(c); onPick?.(c, lon, lat); });
  return view;
}

// ---------- the solar system ----------
// Mean longitude at J2000 and its daily change (degrees), distance (AU), radius (km), tilt, year (days), colours.
export const PLANETS = [
  { name: 'Mercury', L: 252.25, n: 4.09233445, au: 0.387, km: 2440, tilt: 0, year: '88 days', moons: 0, temp: '-180 to 430 °C', c: ['#8c8078', '#5e5650'], fact: 'A day there, sunrise to sunrise, lasts two of its years.' },
  { name: 'Venus', L: 181.98, n: 1.60213034, au: 0.723, km: 6052, tilt: 177, year: '225 days', moons: 0, temp: '465 °C', c: ['#e8c98f', '#c79a56'], fact: 'Hotter than Mercury, and it spins backwards.' },
  { name: 'Earth', L: 100.46, n: 0.98560911, au: 1, km: 6371, tilt: 23.4, year: '365.25 days', moons: 1, temp: '15 °C on average', c: ['#2f78c4', '#3f9a5f', '#f2f7fb'], fact: 'You are here.' },
  { name: 'Mars', L: 355.45, n: 0.52402068, au: 1.524, km: 3390, tilt: 25.2, year: '687 days', moons: 2, temp: '-63 °C on average', c: ['#c4623a', '#8f3f24', '#f0ddd0'], fact: 'Home to Olympus Mons, about two and a half Everests tall.' },
  { name: 'Jupiter', L: 34.4, n: 0.08308529, au: 5.203, km: 69911, tilt: 3.1, year: '11.9 years', moons: 95, temp: '-110 °C at the clouds', c: ['#d8b48a', '#a9774e', '#efe2cd'], fact: 'Heavier than every other planet put together, twice over.' },
  { name: 'Saturn', L: 49.94, n: 0.03344414, au: 9.537, km: 58232, tilt: 26.7, year: '29.4 years', moons: '274 or more', temp: '-140 °C at the clouds', c: ['#e6cf9c', '#c2a36b', '#f3e8c8'], fact: 'It would float, if you had a bathtub big enough.' },
  { name: 'Uranus', L: 313.23, n: 0.01172834, au: 19.19, km: 25362, tilt: 97.8, year: '84 years', moons: '28 or more', temp: '-195 °C', c: ['#9fdde4', '#7cc4d0'], fact: 'It rolls round the Sun on its side.' },
  { name: 'Neptune', L: 304.88, n: 0.00598103, au: 30.07, km: 24622, tilt: 28.3, year: '165 years', moons: 16, temp: '-200 °C', c: ['#3f66d8', '#2947a8', '#a8c4ff'], fact: 'The fastest winds known: over 2,000 km/h.' },
];
const orbitR = (au) => 2.1 + 2.7 * Math.pow(au, 0.5); // squeezed, or Neptune would be off the screen
const ballR = (km) => 0.13 * Math.pow(km / 6371, 0.45);
export const longitude = (p, days) => (((p.L + p.n * days) % 360) + 360) % 360;
function skin(p, i) {
  return texture(512, 256, (c, w, h) => {
    let s = i * 7919 + 13; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    c.fillStyle = p.c[0]; c.fillRect(0, 0, w, h);
    if (i >= 4 || i === 1) for (let y = 0; y < h; y += 2) { c.globalAlpha = 0.12 + 0.4 * Math.abs(Math.sin(y * 0.09 + i) * Math.sin(y * 0.031 * i + 1)); c.fillStyle = p.c[1 + (Math.floor(y / 14 + rnd() * 0.6) % (p.c.length - 1))]; c.fillRect(0, y, w, 2 + rnd() * 3); }
    else for (let k = 0; k < (i === 2 ? 60 : 900); k++) { c.globalAlpha = i === 2 ? 0.9 : 0.12 + rnd() * 0.25; c.fillStyle = p.c[1]; const x = rnd() * w, y = h * (0.12 + 0.76 * rnd()), r = i === 2 ? 8 + rnd() * 26 : 1 + rnd() * rnd() * 16; for (const o of [-w, 0, w]) { c.beginPath(); c.ellipse(x + o, y, r * 1.4, r, rnd() * 3, 0, 7); c.fill(); } }
    c.globalAlpha = 1;
    if (i === 4) { c.fillStyle = '#b5553a'; c.beginPath(); c.ellipse(330, 165, 26, 13, 0, 0, 7); c.fill(); }
    if (i === 2 || i === 3) { c.fillStyle = p.c[2]; c.globalAlpha = 0.92; c.fillRect(0, 0, w, i === 2 ? 20 : 11); c.fillRect(0, h - (i === 2 ? 24 : 9), w, 26); }
    if (i === 2) for (let k = 0; k < 46; k++) { c.globalAlpha = 0.28; c.fillStyle = '#fff'; c.beginPath(); c.ellipse(rnd() * w, rnd() * h, 18 + rnd() * 40, 3 + rnd() * 5, 0, 0, 7); c.fill(); }
  });
}
export function solar(el, onPick) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400); camera.position.set(0, 17, 27);
  scene.add(new THREE.AmbientLight('#a8d2ea', 1.1)); const light = new THREE.PointLight('#fff4dd', 3.2, 0, 0); scene.add(light);
  const sun = new THREE.Mesh(new THREE.SphereGeometry(1.05, 48, 32), new THREE.MeshBasicMaterial({ color: '#ffd27a' })); sun.userData.i = -1; scene.add(sun, glow('#ffb347', 6.4, 0.75), glow('#fff1cf', 3.1, 0.9));
  { const s = new Float32Array(2400 * 3); for (let i = 0; i < 2400; i++) s.set(new THREE.Vector3().randomDirection().multiplyScalar(120 + Math.random() * 90).toArray(), i * 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s, 3)); scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#bfe3f7', size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.65 }))); }
  const belt = new THREE.Group(); { const n = 1500, s = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = orbitR(2.2 + Math.random() * 1.1); s.set([Math.cos(a) * r, (Math.random() - 0.5) * 0.14, Math.sin(a) * r], i * 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s, 3)); belt.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#8fa7b5', size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55 }))); } scene.add(belt);
  const balls = PLANETS.map((p, i) => {
    const r = orbitR(p.au), o = line(arcGeo(r, 0, Math.PI * 2, 200), CYAN, 0.28); o.rotation.x = Math.PI / 2; scene.add(o);
    const g = new THREE.Group(), tilt = new THREE.Group(), R = ballR(p.km), m = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28), new THREE.MeshStandardMaterial({ map: skin(p, i), roughness: 0.9 }));
    m.userData.i = i; tilt.rotation.z = p.tilt * RAD; tilt.add(m); g.add(tilt);
    if (i === 5) { const t = texture(256, 8, (c, w) => { for (let x = 0; x < w; x++) { const q = x / w, gap = q > 0.62 && q < 0.68; c.fillStyle = `rgba(230,208,160,${gap ? 0.05 : 0.35 + 0.5 * Math.abs(Math.sin(q * 34) * Math.sin(q * 11))})`; c.fillRect(x, 0, 1, 8); } }), q = new THREE.RingGeometry(R * 1.25, R * 2.25, 96), u = q.attributes.uv, v = q.attributes.position; for (let k = 0; k < u.count; k++) u.setXY(k, (Math.hypot(v.getX(k), v.getY(k)) - R * 1.25) / R, 0.5); const ring = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = Math.PI / 2; tilt.add(ring); }
    let moon = null; if (i === 2) { moon = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshStandardMaterial({ color: '#c9ced2' })); g.add(moon); }
    const t = label(p.name, { size: 30, scale: 0.0105 }); t.position.y = R + 0.42; t.center.set(0.5, 0); g.add(t); scene.add(g);
    // An easy target to click, bigger than the little ones look.
    const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(R * 1.3, 0.45), 12, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.i = i; g.add(hit);
    return { p, g, m, moon, r };
  });
  let days = 0, speed = 0, follow = -1; const ray = new THREE.Raycaster();
  const view = {
    el, scene, camera, orbit: { minDistance: 1.2, maxDistance: 60, maxPolarAngle: 2.6 },
    fit(a) { camera.fov = a < 1.1 ? Math.min(80, 46 / a) : 42; },
    today() { days = 0; }, speed(v) { speed = v; }, date: () => new Date(Date.now() + days * 864e5),
    pick(i) { follow = i; if (view.controls) { const b = balls[i]; const at = b ? b.g.position.clone() : new THREE.Vector3(), d = b ? ballR(b.p.km) * 7 + 0.7 : 24; view.controls.target.copy(at); camera.position.copy(at).add(b ? at.clone().normalize().multiplyScalar(-d * 0.75).add(new THREE.Vector3(at.z, 0, -at.x).normalize().multiplyScalar(d * 0.55)).add(new THREE.Vector3(0, d * 0.35, 0)) : new THREE.Vector3(0, 17, 27)); } onPick?.(i); },
    frame(dt) {
      days += dt * speed; const now = (Date.now() - Date.UTC(2000, 0, 1, 12)) / 864e5 + days;
      for (const b of balls) { const a = longitude(b.p, now) * RAD, was = b.g.position.clone(); b.g.position.set(Math.cos(a) * b.r, 0, -Math.sin(a) * b.r); b.m.rotation.y += dt * 0.25; if (b.moon) { const k = (now / 27.32) * 6.283; b.moon.position.set(Math.cos(k) * 0.3, 0.02, -Math.sin(k) * 0.3); } if (follow >= 0 && balls[follow] === b && view.controls) { const d = b.g.position.clone().sub(was); view.controls.target.add(d); camera.position.add(d); } }
      belt.rotation.y += dt * 0.01; sun.rotation.y += dt * 0.05;
    },
  };
  onTap(el, (p) => { ray.setFromCamera(p, camera); const h = ray.intersectObjects(scene.children, true).find((x) => x.object.userData.i !== undefined); if (h) view.pick(h.object.userData.i); });
  return view;
}

// ---------- atoms and compounds ----------
export const ATOM_COLOR = { H: '#f2f7fa', C: '#5b6670', N: '#4d7dff', O: '#ff5148', F: '#8be36b', Na: '#b07bff', S: '#ffd84a', Cl: '#4fe06a', P: '#ff9a3c' };
const ATOM_R = { H: 0.26, C: 0.4, N: 0.38, O: 0.37, F: 0.34, Na: 0.62, S: 0.5, Cl: 0.72, P: 0.5 };
export function matter(el) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200); let root = new THREE.Group(), kind = null, reach = 5, shells = []; scene.add(root);
  scene.add(new THREE.AmbientLight('#9fd6f2', 0.9)); const k = new THREE.DirectionalLight('#ffffff', 2.4); k.position.set(4, 6, 8); const b = new THREE.DirectionalLight('#3fb2ee', 2); b.position.set(-6, -3, -5); scene.add(k, b);
  const clear = () => { root.traverse((o) => { o.geometry?.dispose(); if (o.material && o.material.map !== glowTex) o.material.dispose?.(); }); scene.remove(root); root = new THREE.Group(); scene.add(root); shells = []; };
  const place = () => { const a = camera.aspect || 1, d = reach / Math.tan((camera.fov / 2) * RAD) / Math.min(1, a) * 1.12; camera.position.set(d * 0.25, d * 0.22, d * 0.94); view.controls?.target.set(0, 0, 0); };
  const inst = (geo, list, metal) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: metal, clearcoat: 0.6, clearcoatRoughness: 0.3 }), list.length), M = new THREE.Matrix4(); list.forEach(([p, r, c], i) => { m.setMatrixAt(i, M.makeScale(r, r, r).setPosition(p)); m.setColorAt(i, new THREE.Color(c)); }); root.add(m); return m; };
  const view = {
    el, scene, camera, orbit: { minDistance: 1.5, maxDistance: 90 }, fit() { place(); },
    /** An element: its nucleus (that many protons and neutrons, packed) and its electrons, shell by shell. */
    atom(e) {
      clear(); kind = 'atom'; const p = e.n, n = Math.max(0, Math.round(e.m) - e.n), all = p + n, unit = 0.115, list = [];
      for (let i = 0; i < all; i++) { const r = unit * 1.02 * Math.cbrt(i) , y = 1 - (2 * ((i * 0.7548777) % 1)), a = i * 2.39996, q = Math.sqrt(1 - y * y); list.push([new THREE.Vector3(Math.cos(a) * q * r, y * r, Math.sin(a) * q * r), unit, Math.floor(((i + 1) * p) / all) > Math.floor((i * p) / all) ? '#ff8f6b' : '#7fa6bd']); }
      inst(new THREE.SphereGeometry(1, 18, 12), list, 0.05); const nr = unit * Math.cbrt(all) + unit; root.add(glow(CYAN, nr * 5 + 0.5, 0.35));
      const gap = 0.52, start = Math.max(0.7, nr + 0.35);
      e.sh.forEach((count, s) => {
        const r = start + s * gap, g = new THREE.Group(), spin = new THREE.Group(); g.rotation.set(-1.02 + Math.sin(s * 1.9) * 0.28, Math.cos(s * 2.4) * 0.42, 0); g.add(spin); g.add(line(arcGeo(r, 0, Math.PI * 2, 128), CYAN, 0.5));
        for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2, d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: '#dff7ff' })), h = glow(CYAN, 0.32, 0.9); d.position.set(Math.cos(a) * r, Math.sin(a) * r, 0); h.position.copy(d.position); spin.add(d, h); }
        root.add(g); shells.push({ spin, v: (s % 2 ? -1 : 1) * 1.1 / (1 + s * 0.45) });
      });
      reach = start + (e.sh.length - 1) * gap + 0.35; place();
    },
    /** A compound: balls for atoms, sticks for bonds (two or three of them for a double or triple bond). */
    molecule(m) {
      clear(); kind = 'mol'; const at = m.atoms.map((a) => new THREE.Vector3(a[1], a[2], a[3])), small = m.crystal ? 0.8 : 1;
      inst(new THREE.SphereGeometry(1, 28, 20), m.atoms.map((a, i) => [at[i], (ATOM_R[a[0]] ?? 0.45) * small, ATOM_COLOR[a[0]] ?? '#d0a0ff']), 0.1);
      const cyl = new THREE.CylinderGeometry(1, 1, 1, 14), up = new THREE.Vector3(0, 1, 0), sticks = [];
      for (const [i, j, o] of m.bonds) { const d = at[j].clone().sub(at[i]), len = d.length(), dir = d.clone().normalize(), n = Math.round(o + 0.01), side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? up : new THREE.Vector3(1, 0, 0)).normalize(), r = n > 1 ? 0.055 : 0.085 * small;
        for (let q = 0; q < n; q++) { const off = side.clone().multiplyScalar((q - (n - 1) / 2) * 0.17); for (const [from, a] of [[0.25, i], [0.75, j]]) sticks.push([new THREE.Matrix4().compose(at[i].clone().addScaledVector(d, from).add(off), new THREE.Quaternion().setFromUnitVectors(up, dir), new THREE.Vector3(r, len / 2, r)), ATOM_COLOR[m.atoms[a][0]] ?? '#d0a0ff']); } }
      const s = new THREE.InstancedMesh(cyl, new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.5 }), Math.max(1, sticks.length)); s.count = sticks.length; sticks.forEach(([M, c], i) => { s.setMatrixAt(i, M); s.setColorAt(i, new THREE.Color(c)); }); root.add(s);
      reach = Math.max(1.2, ...at.map((p) => p.length())) + 0.7; root.add(glow(BLUE, reach * 3.4, 0.28)); place();
    },
    frame(dt) { root.rotation.y += dt * (kind === 'atom' ? 0.12 : 0.28); for (const s of shells) s.spin.rotation.z += dt * s.v; },
  };
  return view;
}
