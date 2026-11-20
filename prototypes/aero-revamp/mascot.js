/* Mascota de la piel Aero: gota (o pompa) de gel y cristal con cara viva, cuatro estados con pose propia, squash & stretch, mirada al cursor, reacciones y compañeros (pececito payaso y mariposa). Todo three.js; los tiempos viven en `motion.config.js`. */
import * as THREE from 'three';
import { glassMaterial, fresnelMaterial, dropGeometry, glyphSprite } from './glass.js';
import { motion as M } from './motion.config.js';

const P = M.mascot;

/** Objetivos de pose por estado: color, cara, cejas, mirada, postura. Las cejas usan +radianes = esquina interior arriba (triste/preocupado). */
const MOODS = {
  running: { water: 0x1fa8ee, glow: 0x7fe6ff, eyeOpen: 1, eyeSize: 1, brow: -0.22, browY: 0, mouthW: 0.2, mouthC: 0.95, mouthO: 0.55, lookX: 0, lookY: 0.3, tilt: 0, blush: 0.45, tear: 0, sleep: 0, droop: 0 },
  waiting: { water: 0xf4b32e, glow: 0xffe9a0, eyeOpen: 1.2, eyeSize: 1.25, brow: 0.4, browY: 0.07, mouthW: 0.07, mouthC: 0, mouthO: 1, lookX: 0.5, lookY: 0.05, tilt: 0.16, blush: 0.12, tear: 0, sleep: 0, droop: 0 },
  idle: { water: 0x5cc4f2, glow: 0xd6f6ff, eyeOpen: 0, eyeSize: 1, brow: 0.08, browY: -0.03, mouthW: 0.13, mouthC: 0.5, mouthO: 0, lookX: 0, lookY: 0, tilt: 0.05, blush: 0.6, tear: 0, sleep: 1, droop: 0.07 },
  error: { water: 0xe5384f, glow: 0xffb4bc, eyeOpen: 1.1, eyeSize: 1.38, brow: 0.55, browY: 0.04, mouthW: 0.17, mouthC: -0.9, mouthO: 0, lookX: 0, lookY: -0.45, tilt: -0.08, blush: 0.05, tear: 1, sleep: 0, droop: 0.14 },
};

const WATER_VERT = 'varying vec3 vWN; varying vec3 vWV; varying vec3 vP; void main(){ vec4 w = modelMatrix*vec4(position,1.); vWN = normalize(mat3(modelMatrix)*normal); vWV = normalize(cameraPosition-w.xyz); vP = position; gl_Position = projectionMatrix*viewMatrix*w; }';
/** Gel de agua: degradado de espesor, reflejo falso de cielo y césped, ventanas de luz, núcleo cálido y cáusticas internas. */
const WATER_FRAG = `
uniform vec3 uColor; uniform vec3 uGlow; uniform float uT; uniform float uOpa; varying vec3 vWN; varying vec3 vWV; varying vec3 vP;
void main(){
  vec3 N = normalize(vWN), V = normalize(vWV); float ndv = clamp(dot(N, V), 0., 1.);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(vec3(.38, .78, .32), vec3(.62, .88, 1.), smoothstep(-.25, .3, R.y));
  sky += vec3(1.) * exp(-pow(R.y * 5., 2.)) * .55;
  vec3 deep = uColor * (.55 + .5 * smoothstep(-1., 1., N.y));
  vec3 col = mix(deep, uColor * .8 + uGlow * .55, pow(1. - ndv, 1.6));
  col += uColor * .35 * smoothstep(.2, 1., ndv) * smoothstep(-.9, .4, vP.y);
  float F = .05 + .55 * pow(1. - ndv, 3.);
  col = mix(col, sky, F);
  float c = sin(vP.x * 7. + uT * 1.1) * sin(vP.y * 6. - uT * .8) * sin(vP.z * 7. + uT * .9);
  col += uGlow * pow(max(c, 0.), 3.) * .22;
  float s1 = pow(max(dot(R, normalize(vec3(-.5, .7, .6))), 0.), 90.) * 1.3;
  float s2 = pow(max(dot(R, normalize(vec3(.6, -.35, .7))), 0.), 40.) * .45;
  float win = smoothstep(.1, 0., abs(R.x + .45) - .12) * smoothstep(.1, 0., abs(R.y - .5) - .18) * step(0., R.z) * .85;
  gl_FragColor = vec4(col + s1 + s2 + win, uOpa);
}`;
const FILM_FRAG = `
uniform float uT; uniform float uA; varying vec3 vWN; varying vec3 vWV; varying vec3 vP;
void main(){
  vec3 N = normalize(vWN), V = normalize(vWV); float ndv = clamp(dot(N, V), 0., 1.); float f = pow(1. - ndv, 2.);
  vec3 iri = .5 + .5 * cos(6.2831 * (f * 1.6 + vec3(0., .33, .67) + uT * .05 + N.y * .35 + N.x * .2));
  vec3 R = reflect(-V, N); float spec = pow(max(dot(R, normalize(vec3(-.5, .7, .6))), 0.), 70.) + .4 * pow(max(dot(R, normalize(vec3(.6, -.4, .7))), 0.), 40.);
  gl_FragColor = vec4(iri * (f * 1.1 + .2) + spec, clamp((f * .85 + .08 + spec) * uA, 0., 1.));
}`;

/** Textura radial suave en canvas (sombras, destellos, enfoque de luz). */
function radialTexture(stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) r.addColorStop(o, col);
  g.fillStyle = r; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Estrella de cuatro puntas para chispas de transición y brillos. */
function starTexture() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
  g.fillStyle = 'rgba(255,255,255,.95)';
  g.beginPath(); g.moveTo(s / 2, 2); g.lineTo(s / 2 + 3, s / 2 - 3); g.lineTo(s - 2, s / 2); g.lineTo(s / 2 + 3, s / 2 + 3); g.lineTo(s / 2, s - 2); g.lineTo(s / 2 - 3, s / 2 + 3); g.lineTo(2, s / 2); g.lineTo(s / 2 - 3, s / 2 - 3); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Pececito payaso de gel: cuerpo naranja con bandas blancas, cola y aletas que ondulan. */
function createFish(env) {
  const g = new THREE.Group(), tail = new THREE.Group(); g.add(tail);
  const orange = new THREE.MeshPhysicalMaterial({ color: 0xff7a1f, roughness: 0.12, clearcoat: 1, envMap: env, envMapIntensity: 0.9, emissive: 0x6a2000, emissiveIntensity: 0.3 });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, clearcoat: 1, envMap: env });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), orange); body.scale.set(1.55, 0.95, 0.65); g.add(body);
  for (const x of [-0.07, 0.17]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), white); b.scale.set(0.16, 0.99, 0.67); b.position.x = x; g.add(b); }
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 10), orange); fin.position.set(0, 0.2, 0); g.add(fin);
  const tl = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.3, 14), orange); tl.rotation.z = Math.PI / 2; tl.scale.set(1, 1, 0.35); tl.position.x = -0.18; tail.position.x = -0.2; tl.position.x = -0.12; tail.add(tl);
  const eyeM = new THREE.MeshBasicMaterial({ color: 0x05243e });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), eyeM); e.position.set(0.26, 0.05, s * 0.1); g.add(e); const gl = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); gl.position.set(0.275, 0.065, s * 0.115); g.add(gl); }
  g.userData.tail = tail; return g;
}

/** Mariposa translúcida: alas con degradado turquesa-blanco que aletean por rotación. */
function createButterfly() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const gr = x.createRadialGradient(40, 64, 6, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.45, 'rgba(120,225,255,.85)'); gr.addColorStop(1, 'rgba(40,150,230,.55)');
  x.fillStyle = gr; x.beginPath(); x.ellipse(64, 64, 60, 44, 0, 0, 7); x.fill();
  x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 2; for (let i = -2; i <= 2; i++) { x.beginPath(); x.moveTo(4, 64); x.quadraticCurveTo(64, 64 + i * 16, 120, 64 + i * 30); x.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const g = new THREE.Group(), wings = [];
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(), w = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), mat); w.position.set(s * 0.17, 0, 0); w.scale.x = s; piv.add(w); g.add(piv); wings.push(piv);
  }
  const bd = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.16, 4, 8), new THREE.MeshBasicMaterial({ color: 0x0d3b5c })); bd.rotation.x = Math.PI / 2; g.add(bd);
  g.userData = { wings, mat }; return g;
}

/**
 * Crea la mascota.
 * @param {THREE.Texture} env Entorno de cielo para reflejos.
 * @param {{big?: boolean, extras?: boolean}} opts `big`: versión grande con nenúfar, ondas y más chispas; `extras`: compañeros y sombra (false en escenas con su propio escenario).
 * @returns {object} `group`, `setMood`, `setShape`, `look`, `hover`, `poke`, `tick`.
 */
export function createDrop(env, { big = false, extras = true } = {}) {
  const g = new THREE.Group(), rig = new THREE.Group(), body = new THREE.Group(); g.add(rig); rig.add(body);
  const geo = dropGeometry(), sphere = new THREE.SphereGeometry(1.05, 48, 32);
  const shell = new THREE.Mesh(geo, glassMaterial(env, 0xbfeaff, 0.2)); shell.renderOrder = 4; body.add(shell);
  const rim = new THREE.Mesh(geo, fresnelMaterial(0xcdf5ff, 2.3, 1.2)); rim.scale.setScalar(1.012); rim.renderOrder = 5; body.add(rim);
  const waterMat = new THREE.ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, uniforms: { uColor: { value: new THREE.Color(MOODS.running.water) }, uGlow: { value: new THREE.Color(MOODS.running.glow) }, uT: { value: 0 }, uOpa: { value: 0.96 } } });
  const water = new THREE.Mesh(geo, waterMat); water.scale.set(0.9, 0.86, 0.9); water.position.y = -0.04; water.renderOrder = 2; body.add(water);
  const filmMat = new THREE.ShaderMaterial({ vertexShader: WATER_VERT, fragmentShader: FILM_FRAG, transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uA: { value: 1 } } });
  const film = new THREE.Mesh(sphere, filmMat); film.renderOrder = 5; film.visible = false; body.add(film);
  const focus = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.46), new THREE.MeshBasicMaterial({ map: radialTexture([[0, 'rgba(255,255,255,.95)'], [0.4, 'rgba(180,240,255,.5)'], [1, 'rgba(255,255,255,0)']]), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  focus.position.set(0.12, -0.66, 0.62); focus.renderOrder = 3; body.add(focus);

  /* cara */
  const face = new THREE.Group(); face.position.set(0, -0.06, 0.93); body.add(face);
  const eyeBase = new THREE.MeshPhysicalMaterial({ color: 0x04203a, roughness: 0.15, clearcoat: 1 }), irisM = new THREE.MeshBasicMaterial({ color: 0x2e8bd6 }), glintM = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyes = [-1, 1].map((s) => {
    const e = new THREE.Group(), ball = new THREE.Mesh(new THREE.SphereGeometry(0.14, 22, 16), eyeBase); ball.scale.z = 0.5; e.add(ball);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.085, 18), irisM); iris.position.set(0, -0.035, 0.075); e.add(iris);
    const g1 = new THREE.Mesh(new THREE.CircleGeometry(0.042, 12), glintM); g1.position.set(0.05, 0.06, 0.09); e.add(g1);
    const g2 = new THREE.Mesh(new THREE.CircleGeometry(0.02, 10), glintM); g2.position.set(-0.05, -0.06, 0.09); e.add(g2);
    e.userData = { s, iris }; e.renderOrder = 6; face.add(e); return e;
  });
  const closedM = new THREE.MeshBasicMaterial({ color: 0x04203a, transparent: true, opacity: 0 });
  const closed = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 6, 18, Math.PI), closedM); m.rotation.z = Math.PI; m.position.set(s * 0.33, 0.1, 0.05); face.add(m); return m; });
  const browM = new THREE.MeshBasicMaterial({ color: 0x04203a });
  const brows = [-1, 1].map((s) => { const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.13, 4, 8), browM); b.rotation.z = Math.PI / 2; b.userData.s = s; face.add(b); return b; });
  const lipM = new THREE.MeshBasicMaterial({ color: 0x04203a }), inM = new THREE.MeshBasicMaterial({ color: 0x5a1230 }), tongueM = new THREE.MeshBasicMaterial({ color: 0xff8fa8 });
  const mouth = new THREE.Group(); mouth.position.set(0, -0.2, 0.04); face.add(mouth);
  const mouthIn = new THREE.Mesh(new THREE.CircleGeometry(1, 24), inM), mouthRim = new THREE.Mesh(new THREE.CircleGeometry(1, 24), lipM), tongue = new THREE.Mesh(new THREE.CircleGeometry(1, 16), tongueM);
  mouthRim.position.z = -0.002; tongue.position.z = 0.002; mouth.add(mouthRim, mouthIn, tongue);
  let lipMesh = null, lipKey = '';
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xff8fb0, transparent: true, opacity: 0.4, depthWrite: false });
  const cheeks = [-1, 1].map((s) => { const c = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16), cheekMat); c.position.set(s * 0.55, -0.1, -0.03); c.scale.y = 0.6; face.add(c); return c; });
  const tear = new THREE.Mesh(dropGeometry(10), new THREE.MeshPhysicalMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.85, roughness: 0.05, clearcoat: 1, envMap: env })); tear.scale.setScalar(0.075); tear.position.set(-0.4, 0, 0.12); tear.visible = false; face.add(tear);
  const noseM = glassMaterial(env, 0xffffff, 0.5), nose = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), noseM); nose.visible = false; face.add(nose);

  /* destellos de superficie */
  const glintMesh = (w, h, x, y, z, rot, op) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthWrite: false }));
    m.scale.set(w, h, 1); m.position.set(x, y, z); m.rotation.z = rot; m.renderOrder = 7; body.add(m); return m;
  };
  const sheen = [glintMesh(0.36, 0.16, -0.46, 0.52, 0.76, 0.7, 0.85), glintMesh(0.09, 0.09, -0.2, 0.72, 0.72, 0, 0.9), glintMesh(0.22, 0.08, 0.4, -0.72, 0.62, -0.5, 0.5)];

  /* anillo de minipompas (trabajando) y símbolos de estado */
  const ring = new THREE.Group(); rig.add(ring);
  const nMini = big ? 7 : 5;
  const mini = Array.from({ length: nMini }, (_, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.08 + (i % 3) * 0.03, 14, 10), glassMaterial(env, 0xffffff, 0.35)); m.userData.ph = (i / nMini) * Math.PI * 2; ring.add(m); return m; });
  const qS = glyphSprite('?', '#7a4a00'), xS = glyphSprite('✖', '#b0102c'), zS = [0, 1, 2].map(() => glyphSprite('z', '#1b5d8c'));
  for (const s of [qS, xS, ...zS]) { s.scale.setScalar(0.6); s.position.set(0.75, 1.55, 0); s.visible = false; rig.add(s); }

  /* chispas de transición */
  const starTex = starTexture(), sparks = Array.from({ length: big ? 18 : 10 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); s.userData = { life: 0, v: new THREE.Vector3() }; s.visible = false; g.add(s); return s; });
  const emit = (n, speed = 1) => { let c = 0; for (const s of sparks) { if (s.userData.life > 0 || c >= n) continue; c++; const a = Math.random() * 6.283, sp = (0.8 + Math.random() * 1.4) * speed; s.position.set(Math.cos(a) * 0.5, 0.4 + Math.sin(a) * 0.5, 0.9); s.userData.v.set(Math.cos(a) * sp, Math.sin(a) * sp + 0.4, 0); s.userData.life = 0.8 + Math.random() * 0.5; s.userData.max = s.userData.life; s.scale.setScalar(0.18 + Math.random() * 0.22); s.visible = true; } };

  /* extras: sombra, nenúfar, ondas y compañeros */
  let shadow = null, pad = null, ripples = [], fish = null, fly = null;
  if (extras) {
    shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.8), new THREE.MeshBasicMaterial({ map: radialTexture([[0, 'rgba(6,60,110,.55)'], [0.6, 'rgba(6,60,110,.2)'], [1, 'rgba(6,60,110,0)']]), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.04; g.add(shadow);
    fish = createFish(env); fish.scale.setScalar(big ? 1 : 0.78); g.add(fish);
    fly = createButterfly(); fly.scale.setScalar(big ? 1.1 : 0.85); rig.add(fly);
    if (big) {
      pad = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.06, 40), new THREE.MeshPhysicalMaterial({ color: 0x5fc04a, roughness: 0.25, clearcoat: 1, envMap: env, emissive: 0x145a1a, emissiveIntensity: 0.4 }));
      pad.position.y = -1.1; pad.scale.set(1, 1, 0.62); g.add(pad);
      ripples = Array.from({ length: 3 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = -1.06; m.userData.life = 0; g.add(m); return m; });
    }
  }
  const ripple = () => { const r = ripples.find((x) => x.userData.life <= 0); if (r) r.userData.life = 1; };

  /* estado animado */
  let mood = 'running', kind = 'drop', bottom = -1;
  const tgt = { ...MOODS.running }, cur = { ...MOODS.running }, colW = new THREE.Color(MOODS.running.water), colG = new THREE.Color(MOODS.running.glow);
  const jump = { y: 0, vy: 0, pend: 0, hop: 0 }, sq = { s: 0, v: 0 };
  const lookT = { x: 0, y: 0, active: 0 }, lookC = { x: 0, y: 0 };
  let hovering = false, blink = { next: 2.5, t: -1 }, lastT = 0, moodAt = 0, wobble = 0;
  const fishP = new THREE.Vector3(1.3, 0, 0.5), fishYaw = { v: 0 }, fishRoll = { v: 0 }, flyP = new THREE.Vector3(0.9, 1.2, 0.5);

  const rebuildLip = (w, c) => {
    const key = `${w.toFixed(3)}|${c.toFixed(2)}`; if (key === lipKey) return; lipKey = key;
    if (lipMesh) { mouth.remove(lipMesh); lipMesh.geometry.dispose(); }
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-w, 0, 0), new THREE.Vector3(0, -c * w * 1.7, 0), new THREE.Vector3(w, 0, 0));
    lipMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.027, 6, false), lipM); mouth.add(lipMesh);
  };
  const startJump = (p) => { if (jump.pend > 0 || jump.y > 0.01) return; jump.pend = 0.11; jump.p = p; };
  const approach = (a, b, k) => a + (b - a) * k;

  const api = {
    group: g, body, mini,
    /** Cambia la silueta: gota de agua o pompa de jabón iridiscente. */
    setShape(k) {
      kind = k; const bub = k === 'bubble';
      for (const m of [shell, rim, water]) m.geometry = bub ? sphere : geo;
      film.visible = bub; rim.visible = !bub; shell.visible = !bub; focus.visible = !bub; waterMat.uniforms.uOpa.value = bub ? 0.3 : 0.96;
      bottom = bub ? -1.05 : -1; water.scale.set(bub ? 0.86 : 0.9, bub ? 0.86 : 0.86, bub ? 0.86 : 0.9); water.position.y = bub ? 0 : -0.04;
      face.position.set(0, bub ? 0 : -0.06, bub ? 1.0 : 0.93); emit(6);
    },
    /** Fija el estado de ánimo: la tick lo alcanza suavemente y dispara el golpe de transición. */
    setMood(m) {
      if (m === mood && moodAt > 0) return;
      const first = moodAt === 0; mood = m; Object.assign(tgt, MOODS[m]); moodAt = lastT || 0.001;
      if (!first) { sq.v = -3.2; emit(big ? 12 : 7); if (m === 'running') startJump(0.9); wobble = 1; }
    },
    /** Dirección de la mirada en [-1,1] relativa al lienzo (el cursor). */
    look(x, y) { lookT.x = x; lookT.y = y; lookT.active = 3; },
    /** Sorpresa mientras el cursor está encima. */
    hover(on) { hovering = on; if (on) { sq.v = 1.6; wobble = Math.max(wobble, 0.5); } },
    /** Clic: salto con anticipación, chispas y onda. */
    poke() { startJump(1.15); emit(big ? 10 : 6, 1.2); wobble = 1; },
    /** Avanza la animación hasta el instante `t` (s). Con `still` fija la pose final sin movimiento. */
    tick(t, still = false) {
      const dt = still ? 0 : Math.min(0.1, Math.max(0.001, t - lastT)); lastT = t;
      const T = still ? 0 : t, kk = still ? 1 : 1 - Math.exp(-dt * 9);
      for (const key of Object.keys(tgt)) cur[key] = approach(cur[key], tgt[key], kk);
      colW.lerp(new THREE.Color(MOODS[mood].water), kk); colG.lerp(new THREE.Color(MOODS[mood].glow), kk);
      waterMat.uniforms.uColor.value.copy(colW); waterMat.uniforms.uGlow.value.copy(colG); waterMat.uniforms.uT.value = T; filmMat.uniforms.uT.value = T;
      const run = mood === 'running', sleepy = cur.sleep, sad = mood === 'error', wait = mood === 'waiting';

      /* salto, squash & stretch y bote periódico al trabajar */
      if (!still) {
        if (run) { jump.hop -= dt; if (jump.hop <= 0) { jump.hop = 0.95; startJump(0.8); } }
        if (jump.pend > 0) { jump.pend -= dt; if (jump.pend <= 0) { jump.vy = P.jump * jump.p; } }
        jump.vy -= P.gravity * dt; jump.y += jump.vy * dt;
        if (jump.y <= 0) { if (jump.vy < -1.2) { sq.v -= jump.vy * -0.7 * 0.6; if (big) ripple(); } jump.y = 0; jump.vy = Math.max(0, jump.vy); }
        const sT = jump.pend > 0 ? -0.22 * (1 - jump.pend / 0.11) : jump.y > 0.01 ? Math.max(-0.12, Math.min(0.22, jump.vy * 0.05)) : 0;
        sq.v += ((sT - cur.droop - sq.s) * P.stiff - sq.v * P.damp) * dt; sq.s += sq.v * dt;
        wobble = Math.max(0, wobble - dt * 0.9);
      } else { jump.y = 0; sq.s = -cur.droop; sq.v = 0; }
      const breath = still ? 0 : Math.sin(T * (sleepy > 0.5 ? 1.2 : 2.4)) * (sleepy > 0.5 ? 0.04 : 0.014);
      const jig = kind === 'bubble' ? Math.sin(T * 9) * 0.045 * wobble + Math.sin(T * 2.2) * 0.02 : Math.sin(T * 12) * 0.03 * wobble;
      const sy = Math.max(0.55, 1 + sq.s + breath + jig), sxz = 1 / Math.sqrt(sy);
      body.scale.set(sxz * (1 - jig), sy, sxz * (1 + jig * 0.6)); body.position.y = (sy - 1) * -bottom;
      rig.position.y = jump.y;

      /* mirada: cursor si está activo, si no el sesgo del estado; los dormidos y tristes no miran */
      lookT.active = Math.max(0, lookT.active - dt);
      const usePtr = lookT.active > 0 && !sad && sleepy < 0.5 ? 1 : 0;
      const lx = usePtr ? lookT.x : cur.lookX + (wait ? Math.sin(T * 0.9) * 0.4 : 0), ly = usePtr ? lookT.y : cur.lookY + (run ? Math.sin(T * 0.7) * 0.1 : 0);
      lookC.x = approach(lookC.x, hovering ? lookT.x : lx, still ? 1 : 1 - Math.exp(-dt * 6)); lookC.y = approach(lookC.y, hovering ? lookT.y : ly, still ? 1 : 1 - Math.exp(-dt * 6));
      body.rotation.y = lookC.x * 0.38 + (still ? 0 : Math.sin(T * 0.8) * 0.06);
      body.rotation.x = -lookC.y * 0.2 + (sleepy * 0.12);
      body.rotation.z = cur.tilt * (wait && !still ? 0.6 + Math.sin(T * 1.8) * 0.5 : 1) + (still ? 0 : Math.sin(T * 1.1) * 0.03) + (sad && !still ? Math.sin(T * 30) * 0.02 * Math.max(0.3, 1 - (T - moodAt) / 1.5) : 0);
      body.position.x = sad && !still ? Math.sin(T * 38) * 0.012 * Math.max(0.3, 1 - (T - moodAt) / 1.5) : 0;

      /* parpadeo (con doble parpadeo ocasional) */
      if (!still) { blink.next -= dt; if (blink.next <= 0 && blink.t < 0) { blink.t = 0; blink.next = Math.random() < 0.25 ? 0.22 : 2 + Math.random() * 3; } if (blink.t >= 0) { blink.t += dt; if (blink.t > 0.16) blink.t = -1; } }
      const bl = blink.t < 0 ? 0 : Math.sin((blink.t / 0.16) * Math.PI);
      const surprise = hovering ? 1.25 : 1, open = cur.eyeOpen * surprise * (1 - bl * 0.95);
      for (const e of eyes) {
        const s = e.userData.s;
        e.visible = sleepy < 0.55; e.scale.set(cur.eyeSize * (hovering ? 1.12 : 1), Math.max(0.05, open * cur.eyeSize), 1);
        e.position.set(s * 0.33 + lookC.x * 0.07, 0.12 + lookC.y * 0.06 + (cur.eyeSize - 1) * 0.05, 0);
        e.userData.iris.position.set(lookC.x * 0.045, -0.035 + lookC.y * 0.04, 0.075);
      }
      closedM.opacity = Math.min(1, Math.max(0, (sleepy - 0.45) * 3));
      for (const c of closed) c.visible = closedM.opacity > 0.02;
      for (const b of brows) { const s = b.userData.s; b.position.set(s * 0.33 + lookC.x * 0.03, 0.36 + cur.browY + (hovering ? 0.05 : 0) + (cur.eyeSize - 1) * 0.1, 0.04); b.rotation.z = Math.PI / 2 - s * (cur.brow + (hovering ? 0.12 : 0)); }

      /* boca: sonrisa/ceño por curva, abierta con interior y lengua */
      const mO = hovering ? Math.max(cur.mouthO, 0.7) : cur.mouthO, mW = hovering ? Math.max(cur.mouthW * 0.8, 0.09) : cur.mouthW;
      const talk = run && !still ? 0.5 + 0.5 * Math.sin(T * 7) : 1, openAmt = mO * (run ? 0.55 + 0.45 * talk : 1);
      rebuildLip(mW, cur.mouthC * (1 - openAmt * 0.3));
      const wob = sad && !still ? Math.sin(T * 26) * 0.006 : 0;
      mouth.position.set(0, -0.2 + wob, 0.04); mouthIn.visible = mouthRim.visible = tongue.visible = openAmt > 0.08; lipMesh.visible = openAmt < 0.75;
      const mh = Math.max(0.01, openAmt * (mW * 1.15)), mx = mW * (wait || hovering ? 1 : 0.95);
      mouthRim.scale.set(mx * 1.12, mh * 1.14, 1); mouthIn.scale.set(mx, mh, 1); tongue.scale.set(mx * 0.62, mh * 0.5, 1); tongue.position.set(0, -mh * 0.45, 0.002);
      mouthRim.position.y = mouthIn.position.y = -mW * cur.mouthC * 0.3;
      cheekMat.opacity = cur.blush * (0.85 + (still ? 0 : Math.sin(T * 2) * 0.1)) * (hovering ? 1.4 : 1);
      tear.visible = cur.tear > 0.5; if (tear.visible) { const ph = still ? 0.4 : (T * 0.7) % 1; tear.position.set(-0.4, -0.05 - ph * 0.45, 0.1); tear.scale.setScalar(0.075 * (1 - ph * 0.3)); tear.material.opacity = 0.9 * (1 - ph * ph); }
      nose.visible = sleepy > 0.6; if (nose.visible) { const ph = still ? 0.5 : (T * 0.3) % 1; nose.position.set(0.2, -0.17, 0.06); nose.scale.setScalar(ph < 0.88 ? 0.015 + ph * 0.09 : 0.001); }
      for (const [i, m] of sheen.entries()) m.material.opacity = [0.85, 0.9, 0.5][i] * (0.85 + (still ? 0 : Math.sin(T * 1.5 + i) * 0.15));
      focus.material.opacity = 0.7 + (still ? 0 : Math.sin(T * 1.8) * 0.2);

      /* anillo de minipompas y símbolos */
      ring.visible = run; mini.forEach((m) => { const a = T * 1.6 + m.userData.ph; m.position.set(Math.cos(a) * 1.35, 0.3 + Math.sin(a * 2) * 0.35, Math.sin(a) * 1.35); });
      qS.visible = wait; xS.visible = sad;
      for (const s of [qS, xS]) if (s.visible) { s.position.set(0.78, 1.55 + (still ? 0 : Math.sin(T * 3) * 0.06), 0); s.material.opacity = 1; s.scale.setScalar(sad && !still ? 0.6 + Math.max(0, 1 - (T - moodAt) * 2) * 0.3 : 0.6); }
      zS.forEach((s, i) => { s.visible = sleepy > 0.6; if (!s.visible) return; const ph = still ? (i + 0.5) / 3 : (T * 0.35 + i / 3) % 1; s.position.set(0.55 + ph * 0.55, 1.0 + ph * 1.1, 0); s.scale.setScalar(0.28 + ph * 0.38); s.material.opacity = Math.sin(ph * Math.PI); });

      /* chispas */
      for (const s of sparks) { const u = s.userData; if (u.life <= 0) continue; u.life -= dt; if (u.life <= 0 || still) { u.life = 0; s.visible = false; continue; } s.position.addScaledVector(u.v, dt); u.v.multiplyScalar(1 - dt * 1.4); s.material.opacity = Math.min(1, u.life / u.max * 1.6); }
      if (big && !still && Math.random() < dt * 1.2 && !sad) emit(1, 0.35);

      /* extras */
      if (shadow) {
        shadow.scale.set(1 - jump.y * 0.22, 1 - jump.y * 0.22, 1); shadow.material.opacity = 0.9 - jump.y * 0.4;
        if (pad) pad.rotation.y = 0;
        for (const r of ripples) { const u = r.userData; if (u.life <= 0) { r.material.opacity = 0; continue; } u.life -= dt * 0.7; if (still) u.life = 0; const x = 1 - u.life; r.scale.setScalar(0.5 + x * 1.4); r.material.opacity = Math.max(0, u.life) * 0.6; }
        if (big && !still && sleepy > 0.6 && Math.sin(T * 1.2) > 0.998) ripple();
        /* pececito: órbita al trabajar, merodea despierto, flota cansado, boca arriba al fallar */
        const R = big ? 1.55 : 1.3, a = T * 1.25;
        const tg = new THREE.Vector3(), headX = { v: 1 };
        if (run) { tg.set(Math.cos(a) * R, 0.15 + Math.sin(a * 2) * 0.22, Math.sin(a) * R * 0.7 + 0.3); headX.dx = -Math.sin(a) * R; headX.dz = Math.cos(a) * R * 0.7; }
        else if (wait) { const s = Math.sin(T * 1.6); tg.set(s * (R + 0.1), -0.25 + Math.sin(T * 3.1) * 0.1, 0.8); headX.dx = Math.cos(T * 1.6); headX.dz = 0; }
        else if (sleepy > 0.5) { tg.set(1.15 + Math.sin(T * 0.5) * 0.25, -0.62 + Math.sin(T * 0.9) * 0.08, 0.7); headX.dx = Math.cos(T * 0.5); headX.dz = 0; }
        else { tg.set(-1.2 + Math.sin(T * 0.4) * 0.1, 0.55 + Math.sin(T * 0.8) * 0.12, 0.6); headX.dx = 1; headX.dz = 0; }
        fishP.lerp(tg, still ? 1 : 1 - Math.exp(-dt * 3));
        const yawT = Math.atan2(-(headX.dz ?? 0), headX.dx ?? 1); let dy = yawT - fishYaw.v; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); fishYaw.v += dy * (still ? 1 : 1 - Math.exp(-dt * 5));
        fishRoll.v = approach(fishRoll.v, sad ? Math.PI : 0, still ? 1 : 1 - Math.exp(-dt * 3));
        fish.position.copy(fishP); fish.rotation.set(0, fishYaw.v, fishRoll.v); fish.userData.tail.rotation.y = still ? 0.2 : Math.sin(T * (run ? 12 : wait ? 9 : 4)) * 0.55;
        /* mariposa: revolotea esperando, se posa en la punta al dormir */
        const fm = fly.userData.mat, showFly = wait || sleepy > 0.6;
        fm.opacity = approach(fm.opacity, showFly ? 0.92 : 0, still ? 1 : 1 - Math.exp(-dt * 4)); fly.visible = fm.opacity > 0.03;
        const ft = wait ? flyP.set(0.95 + Math.sin(T * 1.7) * 0.35, 1.05 + Math.sin(T * 2.3) * 0.3, 0.55 + Math.cos(T * 1.3) * 0.3) : flyP.set(0.04, 1.84 + (sy - 1) * 1.7, 0.12);
        fly.position.lerp(ft, still ? 1 : 1 - Math.exp(-dt * 5));
        const fl = still ? 0.7 : (wait ? Math.abs(Math.sin(T * 16)) : Math.abs(Math.sin(T * 2.2)) * 0.9) * 1.1 + 0.15;
        fly.userData.wings[0].rotation.y = fl; fly.userData.wings[1].rotation.y = -fl; fly.rotation.set(wait ? 0.5 : 0.2, wait && !still ? Math.sin(T * 1.7) * 0.5 : 0, wait && !still ? Math.sin(T * 2.3) * 0.25 : 0);
      }
    },
  };
  api.setMood('running'); api.setShape('drop');
  return api;
}
