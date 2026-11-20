/* Mascota de Neo Wiwo: el Thinking Orb con cara, antena con inercia y carácter propio por variante (orb, prism, lens).
   Principios aplicados: anticipación y squash & stretch en cada salto, follow-through en la antena/corona, acciones solapadas (la cara gira antes que el cuerpo), micro-vida en reposo (parpadeo, respiración, mirada al cursor) y cuatro poses legibles. */
import * as THREE from 'three';
import { animate } from 'anime';
import { calm, motion as M } from './motion.config.js';
import { LIME, SPHERE_VS, SPHERE_FS, SHARD_VS, SHARD_FS, makeRenderer, shardGeometry, dustPoints, ringSet } from './orb.js';

const C = M.mascot;
const FACE_Z = { orb: 1.03, prism: 1.04, lens: 0.7 };

/** Pose de cada estado: valores objetivo que se animan con la curva expresiva (cuerpo y cara). */
const PRESETS = {
  running: { err: 0, glow: 0.9, speed: 1.7, wobble: 1, jit: 0, fracture: 0, ring: 1, ringSpeed: 1.8, ask: 0, scale: 1, dust: 1, lid: 0.28, size: 1, happy: 0.12, open: 0, brow: -0.25, tilt: 0.04, bulb: 1, bulbRate: 6, dots: 1, qm: 0, zz: 0, stars: 0, spark: 1 },
  waiting: { err: 0, glow: 1, speed: 0.7, wobble: 0.55, jit: 0, fracture: 0, ring: 0.85, ringSpeed: 0.6, ask: 1, scale: 1.05, dust: 0.55, lid: 0, size: 1.28, happy: -0.08, open: 0.7, brow: 1, tilt: 0.22, bulb: 1, bulbRate: 2.6, dots: 0, qm: 1, zz: 0, stars: 0, spark: 0.6 },
  idle: { err: 0, glow: 0.32, speed: 0.35, wobble: 0.3, jit: 0, fracture: 0, ring: 0.4, ringSpeed: 0.22, ask: 0, scale: 0.92, dust: 0.25, lid: 0.12, size: 0.95, happy: 0.9, open: 0, brow: 0, tilt: -0.04, bulb: 0.35, bulbRate: 0.8, dots: 0, qm: 0, zz: 1, stars: 0, spark: 0.55 },
  error: { err: 1, glow: 0.45, speed: 2.6, wobble: 2.2, jit: 1, fracture: 0.22, ring: 0.18, ringSpeed: 0.12, ask: 0, scale: 0.94, dust: 0.08, lid: 0, size: 1, happy: -1, open: 0, brow: 0.5, tilt: -0.2, bulb: 0.9, bulbRate: 15, dots: 0, qm: 0, zz: 0, stars: 1, spark: 0 },
};

const FACE_VS = `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Cara dibujada en un plano: ojos, cejas, boca y mejillas como campos de distancia (sin texturas). */
const FACE_FS = `
uniform float uTime, uBlink, uLid, uSize, uHappy, uOpen, uBrow, uJoy, uErr, uKind, uAlpha;
uniform vec2 uLook;
uniform vec3 uInk;
varying vec2 vP;
#define INK uInk
float sdEll(vec2 p, vec2 r) { float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float cov(float d) { return 1.0 - smoothstep(-0.008, 0.008, d); }
vec4 over(vec4 base, vec3 c, float a) { float o = a + base.a * (1.0 - a); return vec4((c * a + base.rgb * base.a * (1.0 - a)) / max(o, 1e-4), o); }

vec4 eye(vec4 col, vec2 p, float side) {
  vec2 ec = vec2(side * 0.34, 0.07) + uLook * vec2(0.055, 0.04);
  vec2 q = p - ec;
  vec2 r = vec2(0.112, 0.15) * uSize;
  float bl = max(1.0 - uBlink, 0.06);
  vec2 rr = vec2(r.x, r.y * bl);
  float d = uKind > 0.5 ? (abs(q.x) / rr.x + abs(q.y) / rr.y - 1.0) * min(rr.x, rr.y) * 0.72 : sdEll(q, rr);
  float lidY = rr.y * (1.0 - 2.0 * uLid);
  d = max(d, q.y - lidY + (uBrow < 0.0 ? side * q.x * uBrow * 0.5 : 0.0));
  float dj = max(d, -sdEll(q - vec2(0.0, -rr.y * 0.95), rr * vec2(1.22, 1.1)));
  d = mix(d, dj, uJoy);
  col = over(col, INK, cov(d) * (1.0 - uErr));
  vec2 hp = q - vec2(-0.034, 0.05) * uSize - uLook * 0.02;
  col = over(col, vec3(1.0), cov(length(hp) - 0.027) * cov(d + 0.01) * (1.0 - uErr) * (1.0 - uJoy));
  col = over(col, vec3(0.85, 0.85, 1.0), cov(length(q - vec2(0.04, -0.05) * uSize) - 0.013) * cov(d + 0.01) * (1.0 - uErr) * (1.0 - uJoy));
  vec2 x = q;
  float dx = min(seg(x, vec2(-0.085), vec2(0.085)), seg(x, vec2(-0.085, 0.085), vec2(0.085, -0.085))) - 0.017;
  col = over(col, INK, cov(dx) * uErr);
  float a = clamp(abs(uBrow) * 1.4, 0.0, 1.0);
  float yb = 0.215 * uSize + uBrow * 0.06;
  vec2 outerP = ec + vec2(side * 0.1, yb - 0.01);
  vec2 innerP = ec + vec2(-side * 0.1, yb + uBrow * 0.045);
  col = over(col, INK, cov(seg(p, outerP, innerP) - 0.016) * a * 0.9);
  return col;
}

vec4 lensEye(vec4 col, vec2 p) {
  vec2 ec = vec2(0.0, 0.05) + uLook * vec2(0.03, 0.025);
  vec2 q = p - ec;
  float bl = max(1.0 - uBlink, 0.06);
  vec2 rr = vec2(0.36, 0.285 * uSize * bl);
  float d = sdEll(q, rr);
  d = max(d, q.y - rr.y * (1.0 - 2.0 * uLid));
  float dj = max(d, -sdEll(q - vec2(0.0, -rr.y * 0.9), rr * vec2(1.2, 1.1)));
  d = mix(d, dj, uJoy);
  col = over(col, vec3(0.97, 0.97, 1.0), cov(d));
  vec2 iq = q - uLook * vec2(0.115, 0.085);
  float ir = length(iq);
  float iris = cov(ir - 0.178) * cov(d + 0.004);
  vec3 ic = mix(vec3(0.43, 0.43, 1.0), vec3(0.15, 0.15, 0.78), smoothstep(0.02, 0.16, ir));
  ic = mix(ic, vec3(0.23, 1.0, 0.0), smoothstep(0.145, 0.175, ir));
  col = over(col, ic, iris * (1.0 - uJoy));
  float pup = cov(ir - (0.07 + (uSize - 1.0) * 0.12)) * cov(d + 0.004);
  float sp = fract(ir * 13.0 - atan(iq.y, iq.x) / 6.2832 + uTime * 1.6);
  float spiral = cov(abs(sp - 0.5) - 0.2) * step(ir, 0.17);
  col = over(col, INK, pup * (1.0 - uErr) * (1.0 - uJoy));
  col = over(col, INK, spiral * cov(d + 0.004) * uErr);
  col = over(col, vec3(1.0), cov(length(iq - vec2(-0.05, 0.06)) - 0.03) * cov(d + 0.004) * (1.0 - uErr) * (1.0 - uJoy));
  float a = clamp(abs(uBrow) * 1.4, 0.0, 1.0);
  col = over(col, INK, cov(seg(p, vec2(-0.17, 0.375 * uSize + uBrow * 0.07 - uBrow * 0.02), vec2(0.17, 0.375 * uSize + uBrow * 0.07 + (uBrow > 0.0 ? 0.0 : uBrow * 0.04))) - 0.016) * a * 0.9);
  return col;
}

void main() {
  vec2 p = vP;
  vec4 col = vec4(0.0);
  float my = uKind > 1.5 ? -0.42 : -0.3;
  float cheekA = 0.22 + uJoy * 0.4;
  vec3 cheek = mix(vec3(0.72, 1.0, 0.55), vec3(1.0, 0.55, 0.5), uErr);
  col = over(col, cheek, cov(sdEll(p - vec2(-0.5, my + 0.12), vec2(0.075, 0.045))) * cheekA * (uKind > 1.5 ? 0.0 : 1.0));
  col = over(col, cheek, cov(sdEll(p - vec2(0.5, my + 0.12), vec2(0.075, 0.045))) * cheekA * (uKind > 1.5 ? 0.0 : 1.0));
  if (uKind > 1.5) col = lensEye(col, p);
  else { col = eye(col, p, -1.0); col = eye(col, p, 1.0); }
  float w = 0.14 + max(uHappy, 0.0) * 0.035;
  float t = clamp(p.x / w, -1.0, 1.0);
  float cy = my - uHappy * 0.075 * (1.0 - t * t) + sin(p.x * 40.0 + uTime * 11.0) * 0.012 * uErr;
  float dl = max(abs(p.y - cy) - 0.014, abs(p.x) - w);
  col = over(col, INK, cov(dl) * (1.0 - smoothstep(0.2, 0.5, uOpen)));
  vec2 mq = p - vec2(0.0, my - 0.012 - uHappy * 0.02);
  vec2 mr = vec2(0.055 + uOpen * 0.03, 0.012 + uOpen * 0.07);
  float dm = sdEll(mq, mr);
  col = over(col, vec3(0.05, 0.03, 0.22), cov(dm) * smoothstep(0.05, 0.3, uOpen));
  col = over(col, vec3(0.62, 0.92, 0.42), cov(sdEll(mq - vec2(0.0, -mr.y * 0.55), vec2(mr.x * 0.6, mr.y * 0.45))) * cov(dm + 0.008) * smoothstep(0.3, 0.7, uOpen));
  gl_FragColor = vec4(col.rgb, col.a * uAlpha);
}`;

const pointer = { x: -1e4, y: -1e4, t: -1e9 };
let pointerBound = false;
function bindPointer() {
  if (pointerBound) return;
  pointerBound = true;
  addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = performance.now(); }, { passive: true });
}

/** Sprite con un glifo (?, z, ✦) para los gestos de estado; se repinta cuando la fuente ya está cargada. */
function glyph(char, color, size = 0.5) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const tex = new THREE.CanvasTexture(cv);
  const draw = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, 128, 128); g.font = '800 104px "Plus Jakarta Sans", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(char, 64, 70); tex.needsUpdate = true; };
  draw(); document.fonts?.ready.then(draw);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
  s.scale.setScalar(size); s.renderOrder = 12;
  return s;
}

const fade = (v) => THREE.MathUtils.clamp(v, 0, 1);

/**
 * Crea la mascota en `canvas`.
 * @param {HTMLCanvasElement} canvas Lienzo con width/height de render.
 * @param {{mood?: string, cam?: number, kind?: string, rich?: boolean}} opts Estado inicial, cámara, variante y versión grande (rica).
 * @returns {{setMood: Function, setKind: Function, crash: Function, repair: Function, pulse: Function, hop: Function, setActive: Function}}
 */
export function createMascot(canvas, { mood = 'idle', cam = 6.4, kind = 'orb', rich = false } = {}) {
  bindPointer();
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, canvas.width / canvas.height, 0.1, 50);
  camera.position.set(0, 0.1, cam); camera.lookAt(0, 0, 0);

  const st = { ...PRESETS[mood], time: 0, press: 0, hop: 0, sq: 0, kick: 0, pop: 0, yawn: 0, flash: 0, hover: 0 };
  const u = { uTime: { value: 0 }, uWobble: { value: 1 }, uJit: { value: 0 }, uErr: { value: 0 }, uGlow: { value: 1 }, uSpeed: { value: 1 }, uAlpha: { value: 1 } };
  const bodyMat = new THREE.ShaderMaterial({ vertexShader: SPHERE_VS, fragmentShader: SPHERE_FS, uniforms: u, transparent: true });
  const prismGeo = new THREE.IcosahedronGeometry(1, 1); prismGeo.computeVertexNormals();
  const bodies = {
    orb: new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), bodyMat),
    prism: new THREE.Mesh(prismGeo, bodyMat),
    lens: new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), bodyMat),
  };
  bodies.lens.scale.set(1.1, 1.1, 0.68);
  const su = { uTime: u.uTime, uErr: u.uErr, uGlow: u.uGlow, uSpeed: u.uSpeed, uF: { value: 0 } };
  const shards = new THREE.Mesh(shardGeometry(), new THREE.ShaderMaterial({ vertexShader: SHARD_VS, fragmentShader: SHARD_FS, uniforms: su, side: THREE.DoubleSide, transparent: true }));
  const rings = ringSet(), dust = dustPoints(rich ? 110 : 60);
  dust.material.uniforms.uPx.value = canvas.height / 90;

  const fu = { uTime: u.uTime, uBlink: { value: 0 }, uLid: { value: 0 }, uSize: { value: 1 }, uHappy: { value: 0 }, uOpen: { value: 0 }, uBrow: { value: 0 }, uJoy: { value: 0 }, uErr: u.uErr, uKind: { value: 0 }, uAlpha: { value: 1 }, uLook: { value: new THREE.Vector2() }, uInk: { value: new THREE.Color(0x13134d) } };
  const INK = new THREE.Color(0x13134d), CREAM = new THREE.Color(0xfff6ea);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.7), new THREE.ShaderMaterial({ vertexShader: FACE_VS, fragmentShader: FACE_FS, uniforms: fu, transparent: true, depthTest: false, depthWrite: false }));
  face.renderOrder = 10;
  const head = new THREE.Group(); head.add(face);
  const shutter = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.016, 8, 72), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.85, depthTest: false }));
  shutter.renderOrder = 11; head.add(shutter);

  const root = new THREE.Group(); root.add(bodies.orb, bodies.prism, bodies.lens, shards, rings.grp, dust, head);
  scene.add(root);

  const bulbMat = new THREE.MeshBasicMaterial({ color: LIME });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.25, depthWrite: false }));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 14), bulbMat);
  const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), bulbMat);
  const stemGeo = new THREE.CylinderGeometry(0.016, 0.016, 1, 6); stemGeo.translate(0, 0.5, 0);
  const stem = new THREE.Mesh(stemGeo, new THREE.MeshBasicMaterial({ color: 0x2525c8 }));
  scene.add(stem, bulb, halo, crown);

  const dots = [0.05, 0.075, 0.105].map((r, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0 })); m.position.set(0.98 + i * 0.27, 1.02 + i * 0.25, 0.3); scene.add(m); return m; });
  const qm = glyph('?', '#4242ff', 0.78); qm.position.set(1.08, 1.3, 0.4);
  const zs = [0, 1, 2].map(() => glyph('z', '#6e6eff', 0.4));
  const stars = [0, 1, 2].map(() => glyph('✦', '#3bff00', 0.36));
  const sparks = rich ? Array.from({ length: 7 }, (_, i) => { const s = glyph('✦', i % 2 ? '#d8d8ff' : '#3bff00', 0.2 + (i % 3) * 0.06); const a = (i / 7) * 6.283 + 0.4, r = 1.55 + (i % 3) * 0.2; s.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.8, 0.2); s.userData = { ph: i * 1.3, a, r }; return s; }) : [];
  scene.add(qm, ...zs, ...stars, ...sparks);

  const shadows = [[1.0, 0.07], [0.62, 0.1]].map(([s, o]) => { const m = new THREE.Mesh(new THREE.CircleGeometry(s, 40), new THREE.MeshBasicMaterial({ color: 0x292929, transparent: true, opacity: o, depthWrite: false })); m.scale.y = 0.26; m.position.set(0, -1.55, -0.5); scene.add(m); return m; });

  const rt = { kind: 'orb', moodName: mood, look: new THREE.Vector2(), tilt: 0, sleep: mood === 'idle' ? 1 : 0, blinkAt: 1.2, blinkT: -1, dbl: false, lastPtr: 0, bx: 0, by: 1.5, bvx: 0, bvy: 0, prevY: 0 };
  let active = true, last = performance.now();

  /** Variante visual: cuerpo, accesorio y cara cambian a la vez. */
  function setKind(name) {
    rt.kind = name;
    for (const [k, m] of Object.entries(bodies)) m.visible = k === name;
    face.position.z = FACE_Z[name]; shutter.position.z = FACE_Z[name] + 0.012;
    fu.uKind.value = { orb: 0, prism: 1, lens: 2 }[name];
    shutter.visible = name === 'lens'; bulb.visible = stem.visible = halo.visible = name === 'orb'; crown.visible = name === 'prism';
  }
  setKind(kind);

  const visible = () => active && canvas.isConnected && canvas.offsetParent !== null && !document.hidden;

  /** Mirada: cursor si está cerca/activo; si no, el gesto propio del estado (leer, esperar, dormir, temblar). */
  function lookTarget(t, now) {
    const r = canvas.getBoundingClientRect();
    const dx = (pointer.x - (r.left + r.width / 2)) / C.look.range, dy = (pointer.y - (r.top + r.height / 2)) / C.look.range;
    const len = Math.hypot(dx, dy) || 1, k = Math.min(1, len) / len;
    const awake = now - pointer.t < C.look.wake * 1000;
    rt.awake = awake;
    if (rt.moodName === 'running' && !awake) { const s = Math.max(0, Math.floor(t / C.look.scan)); const pat = [-0.85, 0.4, -0.35, 0.85, 0.05]; return [pat[s % 5], -0.22 + (s % 2) * 0.1]; }
    if (rt.moodName === 'error') return [Math.sin(t * 17) * 0.35, Math.cos(t * 23) * 0.25];
    if (rt.moodName === 'waiting' && !awake) return [0, 0.12];
    if (!awake && rt.moodName === 'idle') return [0, -0.3];
    return [dx * k, -dy * k];
  }

  /** Parpadeo con ritmo irregular y parpadeo doble ocasional. */
  function blinkValue(t, dt) {
    if (rt.blinkT < 0 && t >= rt.blinkAt) { rt.blinkT = 0; rt.dbl = Math.random() < C.blink.double; }
    if (rt.blinkT < 0) return 0;
    rt.blinkT += dt / C.blink.dur;
    const v = Math.sin(Math.min(rt.blinkT, 1) * Math.PI);
    if (rt.blinkT >= 1) { rt.blinkT = -1; rt.blinkAt = t + (rt.dbl ? 0.12 : C.blink.every[0] + Math.random() * (C.blink.every[1] - C.blink.every[0])); rt.dbl = false; }
    return v;
  }

  /** Antena y corona: muelle con inercia que sigue el cuerpo (follow-through). */
  function spring(dt, tx, ty) {
    const k = C.antenna.stiffness, c = C.antenna.damping, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) {
      rt.bvx += ((tx - rt.bx) * k - rt.bvx * c) * h; rt.bvy += ((ty - rt.by) * k - rt.bvy * c) * h;
      rt.bx += rt.bvx * h; rt.by += rt.bvy * h;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.05); last = now;
    if (!visible()) return;
    const still = calm();
    if (!still) st.time += dt;
    const t = st.time;
    u.uTime.value = t; u.uWobble.value = st.wobble; u.uJit.value = st.jit; u.uErr.value = st.err; u.uGlow.value = st.glow; u.uSpeed.value = st.speed;

    let lx = 0, ly = 0, blink = 0;
    if (!still) {
      [lx, ly] = lookTarget(t, now);
      const f = 1 - Math.exp(-C.look.follow * dt);
      rt.look.x += (lx - rt.look.x) * f; rt.look.y += (ly - rt.look.y) * f;
      const sleepT = rt.moodName === 'idle' && !rt.awake ? 1 : 0;
      rt.sleep += (sleepT - rt.sleep) * (1 - Math.exp(-(sleepT ? 0.9 : 6) * dt));
      blink = blinkValue(t, dt);
    }
    const joy = fade((st.hover * 0.85 + st.flash) * (1 - st.err));
    const zzz = rt.sleep * st.zz;

    fu.uLook.value.set(rt.look.x, rt.look.y);
    fu.uBlink.value = Math.max(blink, rt.sleep * 0.97 * (0.92 + Math.sin(t * 1.3) * 0.08));
    fu.uLid.value = fade(st.lid); fu.uSize.value = st.size + st.pop; fu.uHappy.value = st.happy + st.hover * 0.45 * (1 - st.err);
    fu.uOpen.value = fade(st.open + st.yawn + zzz * (0.18 + Math.sin(t * 1.3) * 0.08)); fu.uBrow.value = st.brow * (1 - rt.sleep * 0.6) + st.pop * 1.5;
    fu.uJoy.value = joy;

    const breath = 1 + Math.sin(t * (1.15 + st.speed * 0.45)) * 0.022 * (1 + st.glow) + Math.sin(t * 0.55) * 0.01;
    const core = Math.max(0, 1 - st.fracture * 1.6);
    const squash = st.sq + st.press * 0.18 - st.hover * 0.1;
    const sx = (1 + squash * 0.17) * st.scale, sy = (1 - squash * 0.17) * st.scale;
    root.scale.set(sx, sy, sx);
    const bob = Math.sin(t * 0.8) * 0.045 + (rt.moodName === 'running' ? Math.abs(Math.sin(t * 5.2)) * 0.03 : 0);
    root.position.y = st.hop + bob;
    const tiltTarget = st.tilt + st.kick - rt.look.x * 0.07;
    rt.tilt += (tiltTarget - rt.tilt) * (1 - Math.exp(-9 * dt));
    root.rotation.z = rt.tilt; root.rotation.y = Math.sin(t * 0.3) * 0.12 + rt.look.x * 0.18; root.rotation.x = -rt.look.y * 0.1;
    head.rotation.y = rt.look.x * 0.4; head.rotation.x = -rt.look.y * 0.28;

    fu.uInk.value.copy(INK).lerp(CREAM, fade(st.fracture * 2.5));
    const bs = breath * (0.5 + core * 0.5);
    bodies.orb.scale.setScalar(bs); bodies.prism.scale.setScalar(bs * 1.04); bodies.prism.rotation.y = t * 0.15; bodies.lens.scale.set(1.1 * bs, 1.1 * bs, 0.68 * bs);
    u.uAlpha.value = fade(core * 1.4 + st.fracture * 0.42);
    for (const m of Object.values(bodies)) m.visible = m === bodies[rt.kind];
    su.uF.value = st.fracture; shards.visible = st.fracture > 0.005; shards.rotation.y = t * 0.12 * st.fracture;
    rings.grp.rotation.y = t * 0.35 * st.ringSpeed; rings.grp.rotation.z = Math.sin(t * 0.4) * 0.15;
    rings.blue.material.opacity = 0.62 * st.ring; rings.lime.material.opacity = 0.6 * st.ring;
    rings.blue.rotation.z = t * 0.9 * st.ringSpeed; rings.lime.rotation.x = 0.5 + t * 0.7 * st.ringSpeed;
    const ph = (t * 0.55) % 1;
    rings.ask.scale.setScalar(0.75 + ph * 0.6); rings.ask.position.y = 1.0 + ph * 0.55; rings.ask.material.opacity = st.ask * (1 - ph) * 0.8;
    dust.material.uniforms.uTime.value = t; dust.material.uniforms.uDust.value = st.dust;
    shutter.rotation.z = t * (0.5 + st.speed * 0.4); shutter.material.opacity = 0.35 + 0.5 * fade(st.glow) ;

    // antena / corona: la base sigue al cuerpo y el extremo llega tarde y se pasa
    const topY = root.position.y + 0.98 * sy * bs, topX = -Math.sin(rt.tilt) * 0.98;
    const rest = rt.kind === 'prism' ? 0.5 : 0.52;
    const tx = topX - Math.sin(rt.tilt) * rest, ty = topY + Math.cos(rt.tilt) * rest;
    if (still) { rt.bx = tx; rt.by = ty; rt.bvx = rt.bvy = 0; } else spring(dt, tx, ty);
    const dx = rt.bx - topX, dy = rt.by - topY, len = Math.hypot(dx, dy);
    stem.position.set(topX, topY, 0); stem.scale.y = len; stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, 0));
    const pulse = 0.5 + 0.5 * Math.sin(t * st.bulbRate);
    const bc = new THREE.Color(LIME).lerp(new THREE.Color(0x6e6eff), fade(1 - st.bulb)).lerp(new THREE.Color(0xff4a3d), st.err);
    bulbMat.color.copy(bc); halo.material.color.copy(bc);
    halo.material.opacity = (0.12 + 0.3 * pulse) * st.bulb;
    bulb.position.set(rt.bx, rt.by, 0); halo.position.copy(bulb.position); halo.scale.setScalar(1 + pulse * 0.4);
    crown.position.set(rt.bx, rt.by + 0.1, 0); crown.rotation.y = t * (0.8 + st.speed * 0.6); crown.rotation.z = rt.bvx * 0.08; crown.scale.setScalar(0.85 + pulse * 0.25 * st.bulb);

    // gestos de estado
    dots.forEach((d, i) => { const w = fade(Math.sin(t * 5 - i * 0.9) * 0.5 + 0.7); d.material.opacity = st.dots * w; d.scale.setScalar(0.75 + w * 0.45); });
    qm.material.opacity = st.qm * fade(0.7 + Math.sin(t * 3) * 0.3); qm.position.y = 1.3 + st.hop + Math.sin(t * 3) * 0.05; qm.material.rotation = Math.sin(t * 2.2) * 0.2;
    zs.forEach((z, i) => { const p = ((t * 0.28 + i / 3) % 1); z.position.set(0.8 + p * 0.55 + i * 0.05, 0.75 + p * 1.0, 0.3); z.scale.setScalar(0.22 + p * 0.3); z.material.opacity = zzz * Math.sin(p * Math.PI) * 0.9; });
    stars.forEach((s, i) => { const a = t * 3.4 + (i * 6.283) / 3; s.position.set(Math.cos(a) * 0.72, 1.12 + st.hop + Math.sin(a) * 0.16, Math.sin(a) * 0.5 + 0.4); s.material.opacity = st.stars * 0.95; s.material.rotation = a; });
    for (const s of sparks) { const w = 0.5 + 0.5 * Math.sin(t * 1.7 + s.userData.ph); s.material.opacity = st.spark * w * 0.85; s.position.set(Math.cos(s.userData.a + t * 0.12) * s.userData.r, Math.sin(s.userData.a + t * 0.12) * s.userData.r * 0.8 + bob, 0.2); s.scale.setScalar((0.16 + w * 0.12) * (1 + (s.userData.ph % 2) * 0.4)); }
    shadows.forEach((s, i) => { const k = 1 - st.hop * 0.7; s.scale.x = k * st.scale * (1 + squash * 0.1); s.scale.y = 0.26 * k; s.material.opacity = [0.07, 0.1][i] * (1 - st.fracture * 0.6) * k; });
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  /** Salto con anticipación, estiramiento en el aire y aplastamiento al caer. */
  function hop(strength = 1) {
    if (calm()) return;
    const H = C.hop;
    animate(st, {
      sq: [{ to: H.squash * strength, duration: H.anticipate }, { to: -H.stretch * strength, duration: H.rise }, { to: -0.12, duration: H.fall }, { to: H.squash * 0.8 * strength, duration: 70 }, { to: 0, duration: H.settle, ease: M.orb.ease }],
      hop: [{ to: 0, duration: H.anticipate }, { to: H.height * strength, duration: H.rise, ease: 'outQuad' }, { to: 0, duration: H.fall, ease: 'inQuad' }, { to: 0, duration: 70 + H.settle }],
    });
  }

  /** Reacción al entrar en un estado: cada uno entra con su propio gesto. */
  function enter(name) {
    if (calm()) return;
    if (name === 'waiting') { animate(st, { pop: [{ to: 0.35, duration: 120 }, { to: 0, duration: 560, ease: M.orb.ease }] }); hop(0.8); }
    else if (name === 'running') animate(st, { sq: [{ to: 0.4, duration: 130 }, { to: -0.2, duration: 160 }, { to: 0, duration: 420, ease: M.orb.ease }], kick: [{ to: -0.1, duration: 130 }, { to: 0, duration: 520, ease: M.orb.ease }] });
    else if (name === 'idle') animate(st, { yawn: [{ to: 0, duration: 400 }, { to: 0.9, duration: 700, ease: 'outQuad' }, { to: 0, duration: 800, ease: 'inQuad' }], sq: [{ to: 0.1, duration: 400 }, { to: -0.25, duration: 700 }, { to: 0, duration: 800, ease: M.orb.ease }] });
    else if (name === 'error') animate(st, { kick: [{ to: 0.28, duration: 50 }, { to: -0.28, duration: 70 }, { to: 0.2, duration: 70 }, { to: -0.14, duration: 70 }, { to: 0, duration: 300 }] });
  }

  /** Lleva la mascota a un estado con la curva expresiva y su gesto de entrada. */
  function setMood(name, extra = {}, ms = C.mood.ms) {
    const changed = rt.moodName !== name; rt.moodName = name;
    const target = { ...PRESETS[name], ...extra };
    if (calm()) { Object.assign(st, target); rt.sleep = name === 'idle' ? 1 : 0; return; }
    animate(st, { ...target, duration: ms, ease: M.orb.ease });
    if (changed) enter(name);
  }

  const over = () => { if (!calm()) animate(st, { hover: 1, duration: C.hover.in, ease: M.orb.ease }); };
  const out = () => { if (!calm()) animate(st, { hover: 0, duration: C.hover.out, ease: M.orb.ease }); };
  canvas.addEventListener('pointerenter', over); canvas.addEventListener('pointerleave', out);
  canvas.addEventListener('pointerdown', () => { hop(); if (!calm()) animate(st, { flash: [{ to: 1, duration: 120 }, { to: 0, duration: 900, ease: M.orb.ease }] }); });

  return {
    setMood, setKind, hop,
    /** Fractura la mascota en esquirlas; la cara queda flotando entre ellas. */
    crash() { setMood('error', { fracture: 0.72, scale: 1, ring: 0, dust: 0 }, M.orb.crash); },
    /** Recompone las esquirlas y devuelve la mascota a trabajar. */
    repair() { setMood('running', {}, M.orb.repair); },
    /** Pulso breve de presión (cambio de vista o evento). */
    pulse() { if (!calm()) animate(st, { press: [{ to: 1, duration: 120 }, { to: 0, duration: 520, ease: M.orb.ease }] }); },
    setActive(v) { active = v; },
  };
}
