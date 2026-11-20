/* Thinking Orb de Neo Wiwo en three.js: un solo orbe con cuatro «presencias» (trabajando, permiso, vacío, error), fractura por esquirlas y la escena de Ship it. */
import * as THREE from 'three';
import { calm, motion as M } from './motion.config.js';

export const BLUE = 0x4242ff, LIME = 0x3bff00, LAV = 0xd8d8ff;

export const SPHERE_VS = `
uniform float uTime, uWobble, uJit;
varying vec3 vN, vV, vP;
void main() {
  vec3 p = position;
  float w = sin(p.y * 4.0 + uTime * 2.1) * 0.5 + sin(p.x * 5.0 - uTime * 1.7) * 0.5 + sin(p.z * 6.0 + uTime * 2.7) * 0.5;
  p += normal * w * 0.045 * uWobble;
  p += normal * (fract(sin(dot(p.xy + uTime, vec2(12.9, 78.2))) * 43758.5) - 0.5) * 0.04 * uJit;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz; vP = p;
  gl_Position = projectionMatrix * mv;
}`;

const SHADE = `
vec3 orbShade(vec3 n, vec3 v, vec3 pos, float time, float speed, float glow, float err) {
  vec3 l = normalize(vec3(-0.5, 0.8, 0.7));
  float ndl = clamp(dot(n, l) * 0.5 + 0.5, 0.0, 1.0);
  float f = pow(1.0 - max(dot(n, v), 0.0), 2.4);
  float sw = sin(pos.y * 5.0 + time * speed + sin(pos.x * 4.0 - time * speed * 0.7) * 1.6) * 0.5 + 0.5;
  vec3 deep = vec3(0.145, 0.145, 0.784), blue = vec3(0.259, 0.259, 1.0), lav = vec3(0.847, 0.847, 1.0), mid = vec3(0.431, 0.431, 1.0), lime = vec3(0.231, 1.0, 0.0);
  vec3 c = mix(deep, blue, ndl);
  c = mix(c, mid, sw * 0.35 * glow);
  c += lime * f * 0.9 * glow;
  float spec = pow(max(dot(reflect(-l, n), v), 0.0), 38.0);
  c += lav * spec * 0.9;
  c = mix(c, lav, pow(max(dot(n, l), 0.0), 12.0) * 0.25);
  vec3 ec = mix(vec3(0.35, 0.05, 0.05), vec3(0.70, 0.15, 0.12), ndl) + vec3(1.0, 0.5, 0.4) * f * 0.5 + lav * spec * 0.5;
  return mix(c, ec, err);
}`;

export const SPHERE_FS = `
uniform float uTime, uErr, uGlow, uSpeed, uAlpha;
varying vec3 vN, vV, vP;
${SHADE}
void main() { gl_FragColor = vec4(orbShade(normalize(vN), normalize(vV), vP, uTime, uSpeed, uGlow, uErr), uAlpha); }`;

export const SHARD_VS = `
uniform float uF, uTime;
attribute vec3 aC; attribute float aR;
varying vec3 vN, vV, vP;
vec3 rot(vec3 p, vec3 ax, float a) { return p * cos(a) + cross(ax, p) * sin(a) + ax * dot(ax, p) * (1.0 - cos(a)); }
void main() {
  vec3 dir = normalize(aC);
  vec3 ax = normalize(cross(dir, vec3(0.0, 1.0, 0.3)) + 0.001);
  float ang = uF * (0.8 + aR * 2.6) + sin(uTime * 0.8 + aR * 6.0) * 0.05 * uF;
  vec3 p = rot(position - aC, ax, ang);
  vec3 n = rot(dir, ax, ang);
  vec3 pos = aC + p + dir * uF * (0.35 + aR * 1.5);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vN = normalize(normalMatrix * n); vV = -mv.xyz; vP = pos;
  gl_Position = projectionMatrix * mv;
}`;

export const SHARD_FS = `
uniform float uTime, uErr, uGlow, uSpeed, uF;
varying vec3 vN, vV, vP;
${SHADE}
void main() { gl_FragColor = vec4(orbShade(normalize(vN), normalize(vV), vP, uTime, uSpeed, uGlow, uErr), smoothstep(0.01, 0.12, uF) * 0.96); }`;

const DUST_VS = `
uniform float uTime, uDust, uPx;
attribute float aA, aS, aRad, aH, aK;
varying float vK;
void main() {
  float a = aA + uTime * aS;
  vec3 p = vec3(cos(a) * aRad, aH + sin(uTime * 0.9 + aA * 3.0) * 0.12, sin(a) * aRad * 0.8);
  float t = 0.45; p = vec3(p.x, p.y * cos(t) - p.z * sin(t), p.y * sin(t) + p.z * cos(t));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vK = aK; gl_PointSize = uPx * (0.7 + aK * 0.7) * uDust / -mv.z * 5.0;
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FS = `
varying float vK;
void main() {
  float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
  vec3 c = mix(vec3(0.26, 0.26, 1.0), vec3(0.12, 0.84, 0.0), step(0.5, vK));
  gl_FragColor = vec4(c, smoothstep(0.5, 0.15, d) * 0.9);
}`;

/** Crea el renderer transparente de un canvas con el tamaño que declaran sus atributos width/height. */
export function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  r.setPixelRatio(1); r.setSize(canvas.width, canvas.height, false); r.setClearColor(0x000000, 0);
  return r;
}

/** Geometría de esquirlas: icosaedro plano con centroide y azar por cara. */
export function shardGeometry() {
  const g = new THREE.IcosahedronGeometry(0.97, 1);
  const pos = g.attributes.position, n = pos.count / 3;
  const c = new Float32Array(pos.count * 3), r = new Float32Array(pos.count);
  for (let f = 0; f < n; f++) {
    const cx = (pos.getX(f * 3) + pos.getX(f * 3 + 1) + pos.getX(f * 3 + 2)) / 3, cy = (pos.getY(f * 3) + pos.getY(f * 3 + 1) + pos.getY(f * 3 + 2)) / 3, cz = (pos.getZ(f * 3) + pos.getZ(f * 3 + 1) + pos.getZ(f * 3 + 2)) / 3;
    const rnd = Math.random();
    for (let v = 0; v < 3; v++) { c.set([cx, cy, cz], (f * 3 + v) * 3); r[f * 3 + v] = rnd; }
  }
  g.setAttribute('aC', new THREE.BufferAttribute(c, 3)); g.setAttribute('aR', new THREE.BufferAttribute(r, 1));
  return g;
}

/** Nube orbital: puntos que giran alrededor del orbe (azul y lima). */
export function dustPoints(count = 70) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(count), s = new Float32Array(count), rad = new Float32Array(count), h = new Float32Array(count), kk = new Float32Array(count);
  for (let i = 0; i < count; i++) { a[i] = Math.random() * 6.283; s[i] = (0.25 + Math.random() * 0.6) * (Math.random() < 0.5 ? -1 : 1); rad[i] = 1.5 + Math.random() * 0.9; h[i] = (Math.random() - 0.5) * 1.5; kk[i] = Math.random(); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(a, 1)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1)); g.setAttribute('aRad', new THREE.BufferAttribute(rad, 1)); g.setAttribute('aH', new THREE.BufferAttribute(h, 1)); g.setAttribute('aK', new THREE.BufferAttribute(kk, 1));
  const m = new THREE.ShaderMaterial({ vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uDust: { value: 1 }, uPx: { value: 1 } } });
  const p = new THREE.Points(g, m); p.frustumCulled = false;
  return p;
}

/** Anillos orbitales del orbe: dos finos (azul y lima) y uno de «pregunta» que se expande. */
export function ringSet() {
  const grp = new THREE.Group();
  const mk = (r, t, color, tilt) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 10, 120), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }));
    m.rotation.set(tilt[0], tilt[1], tilt[2]); grp.add(m); return m;
  };
  return { grp, blue: mk(1.5, 0.013, BLUE, [1.25, 0.2, 0]), lime: mk(1.78, 0.011, LIME, [0.5, 0.9, 0.4]), ask: mk(1.2, 0.02, LIME, [Math.PI / 2, 0, 0]) };
}

/** Estela de partículas: cada punto nace en el orbe y envejece de lima a azul. */
function trailPoints(n) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aBirth', new THREE.BufferAttribute(new Float32Array(n).fill(-99), 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
    vertexShader: `uniform float uTime, uPx; attribute float aBirth; varying float vT;
      void main(){ float t = clamp((uTime - aBirth) / 2.4, 0.0, 1.0); vT = t; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uPx * mix(11.0, 2.0, t) / -mv.z * 4.0; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vT; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5 || vT >= 1.0) discard;
        vec3 c = mix(vec3(0.231, 1.0, 0.0), vec3(0.259, 0.259, 1.0), smoothstep(0.0, 0.85, vT));
        gl_FragColor = vec4(c, smoothstep(0.5, 0.1, d) * (1.0 - vT) * 0.32); }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false;
  return p;
}

/** Tarjetas de cristal que flotan en el cielo y pasan junto al orbe al subir (guiño a los paneles de Neo). */
function skyCards(count) {
  const grp = new THREE.Group(), geo = new THREE.PlaneGeometry(1.5, 0.95), edge = new THREE.EdgesGeometry(geo);
  for (let i = 0; i < count; i++) {
    const c = new THREE.Group(), s = 0.7 + Math.random() * 0.9;
    c.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xfffffc, transparent: true, opacity: 0.5, depthWrite: false })));
    c.add(new THREE.LineSegments(edge, new THREE.LineBasicMaterial({ color: i % 3 === 0 ? LIME : BLUE, transparent: true, opacity: 0.55 })));
    c.scale.setScalar(s); c.position.set((Math.random() < 0.5 ? -1 : 1) * (1.6 + Math.random() * 2.4), 2.5 + i * (46 / count), -1.5 - Math.random() * 3);
    c.rotation.set(0, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.25); grp.add(c);
  }
  return grp;
}

/**
 * Escena de Ship it: el orbe carga energía sobre su plataforma, se eleva y deja una estela lima→azul entre tarjetas de cristal.
 * @param {HTMLCanvasElement} canvas Lienzo 720×442.
 * @returns {{start: Function, stop: Function, time: Function}}
 */
export function createLaunchScene(canvas) {
  const L = M.launch;
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, canvas.width / canvas.height, 0.1, 80);
  const u = { uTime: { value: 0 }, uWobble: { value: 1 }, uJit: { value: 0 }, uErr: { value: 0 }, uGlow: { value: 1 }, uSpeed: { value: 1.7 }, uAlpha: { value: 1 } };
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.7, 48, 36), new THREE.ShaderMaterial({ vertexShader: SPHERE_VS, fragmentShader: SPHERE_FS, uniforms: u, transparent: true }));
  const ring = ringSet(); ring.grp.scale.setScalar(0.5); ring.ask.visible = false;
  const rocket = new THREE.Group(); rocket.add(orb, ring.grp); scene.add(rocket);

  const pad = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshBasicMaterial({ color: 0xfffffc, transparent: true, opacity: 0.7 }));
  const padRing = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.78, 96), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  const padRing2 = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.33, 96), new THREE.MeshBasicMaterial({ color: BLUE, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
  const shock = new THREE.Mesh(new THREE.RingGeometry(0.98, 1, 96), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0, side: THREE.DoubleSide }));
  for (const m of [disc, padRing, padRing2, shock]) { m.rotation.x = -Math.PI / 2; pad.add(m); }
  scene.add(pad);

  const motes = (() => {
    const n = 90, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const m = new THREE.PointsMaterial({ color: LIME, size: 0.07, transparent: true, opacity: 0.9, depthWrite: false });
    return Object.assign(new THREE.Points(g, m), { n, seed: Array.from({ length: n }, () => [Math.random() * 6.283, 0.6 + Math.random() * 0.4, Math.random()]) });
  })();
  motes.frustumCulled = false; scene.add(motes);

  const N = 700, trail = trailPoints(N); scene.add(trail);
  trail.material.uniforms.uPx.value = canvas.height / 40;
  const cards = skyCards(16); scene.add(cards);
  let head = 0, t0 = 0, raf = 0, running = false, camY = 0.9, lastNow = 0, T = 0;

  const yAt = (t) => { const s = Math.max(0, t - L.charge); return 0.9 + Math.sin(t * 2) * 0.04 * (1 - Math.min(1, s)) + 7 * (s - (1 - Math.exp(-0.9 * s)) / 0.9); };

  function emit(pos, t) {
    const p = trail.geometry.attributes.position, b = trail.geometry.attributes.aBirth;
    for (let i = 0; i < 4; i++) {
      p.setXYZ(head, pos.x + (Math.random() - 0.5) * 0.18, pos.y - 0.45 - Math.random() * 0.15, pos.z + (Math.random() - 0.5) * 0.18); b.setX(head, t);
      head = (head + 1) % N;
    }
    p.needsUpdate = true; b.needsUpdate = true;
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
    T = calm() ? L.end : Math.min((now - t0) / 1000, L.hold);
    const t = T, s = Math.max(0, t - L.charge), charge = Math.min(1, t / L.charge);
    u.uTime.value = t; trail.material.uniforms.uTime.value = t;
    const y = yAt(t); rocket.position.y = y;
    orb.scale.set(1 - (t < L.charge ? charge * 0.08 : 0), 1 + (t < L.charge ? -charge * 0.12 : Math.min(0.22, s * 0.3)), 1);
    u.uGlow.value = 0.9 + (t < L.lift ? charge * 0.6 : 0.6);
    ring.grp.scale.setScalar(0.5 + (t < L.charge ? 0.1 * (1 - charge) : 0.06)); ring.grp.rotation.y = t * (0.5 + charge * 3);
    ring.blue.material.opacity = 0.7; ring.lime.material.opacity = 0.75;
    padRing.material.opacity = 0.9 * (s > 0 ? Math.max(0, 1 - s * 0.5) : 0.6 + 0.4 * Math.sin(t * 6) * charge);
    const sh = s > 0 ? Math.min(1, s / 1.4) : 0;
    shock.scale.setScalar(1 + sh * 3.6); shock.material.opacity = s > 0 ? (1 - sh) * 0.8 : 0;
    const mp = motes.geometry.attributes.position;
    for (let i = 0; i < motes.n; i++) {
      const [a, r0, k] = motes.seed[i], p = t < L.charge ? (charge * 1.6 + k) % 1 : 1, rad = (1 - p) * 2.4 * r0 + 0.05;
      mp.setXYZ(i, Math.cos(a + p * 4) * rad, 0.15 + p * (y - 0.15), Math.sin(a + p * 4) * rad);
    }
    mp.needsUpdate = true; motes.material.opacity = t < L.charge ? 0.9 : Math.max(0, 0.9 - s);
    if (t >= L.charge) emit(rocket.position, t);
    camY += (Math.max(0.9, y - 0.4) - camY) * Math.min(1, dt * 3.2);
    camera.position.set(Math.sin(t * 0.35) * 0.5, camY + 1.3, 8.6 - Math.min(1.2, s * 0.25)); camera.lookAt(0, camY + 0.9, 0);
    pad.visible = camY < 14;
    renderer.render(scene, camera);
  }

  return {
    /** Reinicia y arranca la escena. */
    start() {
      T = 0; head = 0; trail.geometry.attributes.aBirth.array.fill(-99); camY = 0.9;
      t0 = performance.now(); lastNow = t0; running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    time: () => T,
  };
}
