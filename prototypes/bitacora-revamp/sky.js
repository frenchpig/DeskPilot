/* Cielo de la bitácora (three.js): nebulosa, estrellas que titilan, un pequeño sistema solar con órbitas lentas y estrellas fugaces. Alerta roja en errores. */
import * as THREE from 'three';
import { calm, k, motion as M } from './motion.config.js';

const STAR_VERT = `
attribute float aSize; attribute float aPh; attribute vec3 aCol; uniform float uT; uniform float uPx; uniform float uAlert;
varying vec3 vCol; varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mv;
  float tw = .55 + .45 * sin(uT * (.8 + aPh * 1.7) + aPh * 40.);
  tw = mix(tw, step(.5, fract(uT * 3. + aPh * 9.)) * .5 + .4, uAlert * .35);
  gl_PointSize = aSize * uPx * (14. / -mv.z) * (.7 + .3 * tw);
  vCol = mix(aCol, vec3(1., .45, .4), uAlert * .55); vA = tw;
}`;
const STAR_FRAG = `
precision mediump float; varying vec3 vCol; varying float vA;
void main(){ vec2 p = gl_PointCoord - .5; float d = length(p); if (d > .5) discard;
  float core = smoothstep(.5, .0, d); gl_FragColor = vec4(vCol * (.5 + core), core * core * vA + .08 * vA); }`;

const NEB_FRAG = `
precision mediump float; uniform float uT; uniform float uAlert; uniform float uPulse; uniform vec2 uRes; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.02; a *= .5; } return s; }
void main(){
  vec2 uv = vUv * vec2(uRes.x / uRes.y, 1.) * 1.6; float t = uT * .012;
  float n = fbm(uv + vec2(t, -t * .6)); float m = fbm(uv * 1.7 - vec2(t * .8, t) + n * 1.3);
  vec3 base = vec3(.031, .027, .09);
  vec3 violet = vec3(.17, .09, .33), blue = vec3(.06, .13, .3), ember = vec3(.36, .16, .06);
  vec3 col = base + violet * smoothstep(.35, .85, n) * .75 + blue * smoothstep(.4, .9, m) * .8;
  col += ember * pow(smoothstep(.5, 1., fbm(uv * .8 + vec2(3.1, t * 2.))), 2.) * (.4 + .5 * (1. - vUv.y));
  col = mix(col, col * vec3(1.6, .35, .35) + vec3(.07, 0., 0.), uAlert * .7);
  col += uPulse * vec3(.12, .08, .04);
  gl_FragColor = vec4(col, 1.);
}`;

/** Textura de bandas para los planetas (canvas 2D pequeño; sin imágenes externas). */
function bandTexture(colors, seed) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  for (let y = 0; y < 64; y++) { g.fillStyle = colors[Math.floor((Math.sin(y * 0.55 + seed) * 0.5 + 0.5 + (y % 9) / 18) * colors.length) % colors.length]; g.fillRect(0, y, 4, 1); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * Crea el cielo estrellado detrás de toda la interfaz.
 * @param {HTMLCanvasElement} canvas Lienzo fijo a pantalla completa.
 * @returns {{pulse: (ms?: number) => void, setAlert: (v: number) => void}} Control del cielo; el bucle se gestiona solo.
 */
export function createSky(canvas) {
  const rd = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  rd.setPixelRatio(Math.min(devicePixelRatio, 1.5) * M.sky.scale);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(48, 1, 0.1, 80); cam.position.set(0, 0, 10);
  const U = { uT: { value: 0 }, uAlert: { value: 0 }, uPulse: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 } };

  const neb = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, .9999, 1.); }', fragmentShader: NEB_FRAG, uniforms: U, depthTest: false, depthWrite: false }));
  neb.frustumCulled = false; neb.renderOrder = -2; scene.add(neb);

  const N = 1100, pos = new Float32Array(N * 3), sz = new Float32Array(N), ph = new Float32Array(N), col = new Float32Array(N * 3);
  const TINT = [[1, .96, .85], [1, .8, .45], [.55, .9, .9], [.85, .85, 1]];
  for (let i = 0; i < N; i++) {
    pos.set([(Math.random() - 0.5) * 70, (Math.random() - 0.5) * 40, -3 - Math.random() * 30], i * 3);
    sz[i] = 0.7 + Math.pow(Math.random(), 4) * 3.2; ph[i] = Math.random(); col.set(TINT[Math.floor(Math.random() * TINT.length)], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  sg.setAttribute('aPh', new THREE.BufferAttribute(ph, 1)); sg.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  stars.frustumCulled = false; scene.add(stars);

  /* sistema solar en miniatura: sol, tres mundos y una luna, con sus órbitas dibujadas como trazos finos */
  const system = new THREE.Group(); system.position.set(9.5, 4.6, -9); system.rotation.set(-0.5, 0, 0.18); scene.add(system);
  scene.add(new THREE.AmbientLight(0x3a3560, 1.1));
  const sun = new THREE.PointLight(0xffc15e, 90, 0, 1.6); sun.position.copy(system.position); sun.position.z += 2; scene.add(sun);
  const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(0.62, 28, 20), new THREE.MeshBasicMaterial({ color: 0xffc45a })); system.add(sunMesh);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshBasicMaterial({ color: 0xff9d36, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending })); system.add(glow);
  const WORLDS = [
    { r: 2.1, e: 0.9, size: 0.2, per: 70, cols: ['#c9803a', '#e0a35a', '#8e5524'], seed: 1 },
    { r: 3.4, e: 0.8, size: 0.34, per: 130, cols: ['#3aa6a0', '#2c7f86', '#7ad2c8'], seed: 3, ring: true },
    { r: 4.9, e: 0.88, size: 0.27, per: 210, cols: ['#8a6ad0', '#5b44a0', '#b9a6ec'], seed: 5, moon: true },
  ];
  const bodies = [];
  for (const w of WORLDS) {
    const pts = Array.from({ length: 129 }, (_, i) => new THREE.Vector3(Math.cos((i / 128) * Math.PI * 2) * w.r, Math.sin((i / 128) * Math.PI * 2) * w.r * w.e, 0));
    system.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xe7ddc8, transparent: true, opacity: 0.16 })));
    const g = new THREE.Group(), m = new THREE.Mesh(new THREE.SphereGeometry(w.size, 24, 16), new THREE.MeshStandardMaterial({ map: bandTexture(w.cols, w.seed), roughness: 0.85 }));
    g.add(m);
    if (w.ring) { const rg = new THREE.Mesh(new THREE.RingGeometry(w.size * 1.45, w.size * 2.1, 48), new THREE.MeshBasicMaterial({ color: 0xe7ddc8, transparent: true, opacity: 0.45, side: THREE.DoubleSide })); rg.rotation.x = 1.15; g.add(rg); }
    let moon = null;
    if (w.moon) { moon = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 1 })); g.add(moon); }
    system.add(g); bodies.push({ g, w, moon, a: Math.random() * 6.28 });
  }

  /* estrellas fugaces: una línea que cruza el cielo cada cierto tiempo */
  const streak = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.03), new THREE.MeshBasicMaterial({ color: 0xfff3d0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  streak.position.z = -6; scene.add(streak);
  let shoot = { t: 0, on: false, x: 0, y: 0 }, nextShoot = performance.now() + 4000;

  let W = 1, H = 1;
  function resize() {
    W = innerWidth; H = innerHeight; rd.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
    U.uRes.value.set(W, H); U.uPx.value = rd.getPixelRatio() * Math.min(1.3, H / 800);
  }
  addEventListener('resize', () => { resize(); draw(); });

  let T = 0;
  function draw() {
    U.uT.value = T;
    for (const b of bodies) {
      const ang = b.a + (T / b.w.per) * Math.PI * 2;
      b.g.position.set(Math.cos(ang) * b.w.r, Math.sin(ang) * b.w.r * b.w.e, 0); b.g.rotation.y = T * 0.2;
      if (b.moon) b.moon.position.set(Math.cos(T * 0.6) * 0.5, Math.sin(T * 0.6) * 0.5, 0);
    }
    glow.scale.setScalar(1 + 0.05 * Math.sin(T * 1.3));
    cam.position.x = Math.sin(T * 0.03) * 0.35; cam.lookAt(0, 0, 0);
    rd.render(scene, cam);
  }

  let pulseV = 0;
  const alertV = { v: 0 };
  let last = performance.now(), acc = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const lvl = document.body.dataset.motion;
    if (document.hidden || document.body.dataset.stars === 'off') return;
    if (lvl === 'none' || calm()) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
    if (acc < 1 / M.sky.fps) return;
    T += acc * k(); acc = 0;
    pulseV = Math.max(0, pulseV - 0.05); U.uPulse.value = pulseV;
    U.uAlert.value = alertV.v;
    if (!shoot.on && now > nextShoot) { shoot = { t: 0, on: true, x: -8 + Math.random() * 10, y: 3 + Math.random() * 3 }; nextShoot = now + M.sky.shooting[0] + Math.random() * (M.sky.shooting[1] - M.sky.shooting[0]); }
    if (shoot.on) {
      shoot.t += 0.035; streak.position.set(shoot.x + shoot.t * 9, shoot.y - shoot.t * 4.4, -6); streak.rotation.z = -0.43;
      streak.material.opacity = Math.sin(Math.min(1, shoot.t) * Math.PI) * 0.9; if (shoot.t >= 1) { shoot.on = false; streak.material.opacity = 0; }
    }
    draw();
  }
  resize(); T = 12; draw(); requestAnimationFrame(loop);

  return {
    pulse(ms = 260) { pulseV = Math.min(1, ms / 300); },
    setAlert(v) { alertV.v = v; if (calm()) { U.uAlert.value = v; draw(); } },
  };
}
