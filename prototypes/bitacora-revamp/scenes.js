/* Escenas 3D de la bitácora. Error: una estrella que estalla en supernova y deja un remanente oscuro (se repara en reverso). Ship it: la sonda despega del campamento y el trabajo hecho se dibuja como constelación. */
import * as THREE from 'three';
import { animate } from 'anime';
import { calm } from './motion.config.js';

const FPS = 30;
/** Bucle con tope de fotogramas, pausado con la pestaña oculta. */
function loop(update) {
  let on = false, raf = 0, last = 0;
  const frame = (now) => {
    if (!on) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || now - last < 1000 / FPS) return;
    last = now; update(now / 1000);
  };
  return { start() { if (!on) { on = true; raf = requestAnimationFrame(frame); } }, stop() { on = false; cancelAnimationFrame(raf); } };
}

const stars = (n, spread, depth) => {
  const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.6, -depth - Math.random() * depth], i * 3);
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xf6eed8, size: 0.08, transparent: true, opacity: 0.85, depthWrite: false }));
};

const PART_VERT = `
attribute vec3 dir; attribute float spd; attribute float sz; uniform float explode; uniform float uPx; uniform float time; varying float vK;
void main() {
  float e = explode;
  vec3 p = position + dir * spd * e * 2.4 + dir * sin(time * 2. + spd * 9.) * .03 * e;
  vK = clamp(1. - e * .55, 0., 1.);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_PointSize = sz * uPx * (1. + (1. - e) * .6) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const PART_FRAG = `
precision highp float; uniform vec3 tint; uniform float explode; varying float vK;
void main() { float d = length(gl_PointCoord - .5); if (d > .5) discard;
  vec3 c = mix(vec3(1., .93, .65), tint, smoothstep(0., 1., explode)); gl_FragColor = vec4(c, (1. - d * 2.) * (.25 + vK * .5)); }`;

/**
 * Escena de error: supernova. `crash` hace estallar la estrella; `repair` la recompone.
 * @param {HTMLCanvasElement} canvas Lienzo visible del bloque de error.
 * @returns {{crash(): void, repair(): void, setActive(on: boolean): void}}
 */
export function createErrorScene(canvas) {
  const rd = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  rd.setPixelRatio(Math.min(devicePixelRatio, 1.5)); rd.setSize(canvas.clientWidth || 340, canvas.clientHeight || 260, false);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, (canvas.clientWidth || 340) / (canvas.clientHeight || 260), 0.1, 60); cam.position.set(0, 0, 8);
  scene.add(new THREE.AmbientLight(0x6a5a7a, 0.6));
  const sun = new THREE.PointLight(0xffb060, 30, 30); sun.position.set(0, 0, 3); scene.add(sun);
  const bg = stars(160, 24, 6); scene.add(bg);

  const starMat = new THREE.MeshStandardMaterial({ color: 0xffd36a, emissive: 0xff8a2a, emissiveIntensity: 1.4, roughness: 0.6 });
  const star = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 24), starMat); scene.add(star);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.5, 24, 16), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(halo);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 8, 80), new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(ring);

  const N = 520, pos = new Float32Array(N * 3), dir = new Float32Array(N * 3), spd = new Float32Array(N), sz = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection(); pos.set(v.clone().multiplyScalar(0.9).toArray(), i * 3); dir.set(v.toArray(), i * 3);
    spd[i] = 0.5 + Math.random() * 2.4; sz[i] = 0.5 + Math.random() * 1.4;
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('dir', new THREE.BufferAttribute(dir, 3)); pg.setAttribute('spd', new THREE.BufferAttribute(spd, 1)); pg.setAttribute('sz', new THREE.BufferAttribute(sz, 1));
  const PU = { explode: { value: 0 }, uPx: { value: rd.getPixelRatio() * 26 }, time: { value: 0 }, tint: { value: new THREE.Color(0xff5a2a) } };
  const pts = new THREE.Points(pg, new THREE.ShaderMaterial({ vertexShader: PART_VERT, fragmentShader: PART_FRAG, uniforms: PU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false; scene.add(pts);

  const st = { boom: 0, heal: 0, shake: 0, nova: 1 };
  const GOLD = new THREE.Color(0xffd36a), EMBER = new THREE.Color(0xff8a2a), DEAD = new THREE.Color(0x2a1a22), HEAL = new THREE.Color(0x65d2d2);
  const runner = loop((t) => {
    const b = st.boom, still = calm();
    PU.time.value = t; PU.explode.value = b;
    star.scale.setScalar(Math.max(0.28, 1 - b * 0.72) * (1 + (still ? 0 : Math.sin(t * 2.4) * 0.03 * (1 - b))));
    star.position.set((Math.random() - 0.5) * st.shake, (Math.random() - 0.5) * st.shake, 0);
    starMat.color.copy(GOLD).lerp(DEAD, Math.min(1, b * 1.2)).lerp(HEAL, st.heal);
    starMat.emissive.copy(EMBER).lerp(new THREE.Color(0x120808), Math.min(1, b * 1.3)).lerp(HEAL, st.heal * 0.5);
    starMat.emissiveIntensity = 1.4 * (1 - b * 0.9);
    halo.scale.setScalar(star.scale.x * (1 + st.nova * 3)); halo.material.opacity = 0.18 * (1 - b) + st.nova * 0.35 * (1 - st.nova);
    ring.scale.setScalar(0.4 + st.nova * 5); ring.material.opacity = st.nova > 0 && st.nova < 1 ? (1 - st.nova) * 0.85 : 0;
    pts.visible = b > 0.01; sun.intensity = 30 * (1 - b * 0.8);
    PU.tint.value.copy(EMBER).lerp(HEAL, st.heal);
    bg.rotation.z = still ? 0 : t * 0.01;
    rd.render(scene, cam);
  });

  return {
    crash() {
      st.boom = 0; st.heal = 0; st.nova = 0;
      animate(st, { shake: [{ to: 0.2, duration: 420 }, { to: 0, duration: 120 }] });
      animate(st, { boom: { to: 1, duration: 1500, delay: 360, ease: 'outExpo' }, nova: { to: 1, duration: 1400, delay: 400, ease: 'outCubic' } });
    },
    repair() { animate(st, { boom: { to: 0, duration: 1100, ease: 'inOutCubic' }, heal: { to: 1, duration: 900 } }); },
    setActive(on) { if (on) { st.boom = 0; st.heal = 0; st.nova = 1; runner.start(); } else runner.stop(); },
  };
}

/* ───────── SHIP IT ───────── */
const WORK = [[-3.2, 4.5], [-1.9, 6.2], [-0.4, 5], [1.2, 7], [2.6, 5.6], [3.4, 8.2], [0.9, 9.2], [-1.4, 8.6], [-2.8, 7.4]];
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 1], [2, 7], [3, 6]];

/**
 * Escena de lanzamiento: campamento nocturno, la sonda despega de su trípode y el trabajo hecho se dibuja como constelación.
 * @param {HTMLCanvasElement} canvas 720×442.
 * @returns {{start(): void, stop(): void, time(): number}}
 */
export function createLaunchScene(canvas) {
  const rd = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  rd.setPixelRatio(1); rd.setSize(canvas.width, canvas.height, false); rd.setClearColor(0x070615, 1);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(46, canvas.width / canvas.height, 0.1, 120);
  scene.add(new THREE.AmbientLight(0x9a9ac4, 1.1));
  const fireLight = new THREE.PointLight(0xff9d36, 12, 14); fireLight.position.set(1.6, 0.5, 1); scene.add(fireLight);
  const moon = new THREE.DirectionalLight(0x9fb4ff, 0.7); moon.position.set(-4, 6, 3); scene.add(moon);

  const sky = stars(420, 70, 20); sky.position.y = 14; scene.add(sky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 40), new THREE.MeshStandardMaterial({ color: 0x15142a, roughness: 1 })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const hills = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x100f22, roughness: 1 })); hills.position.set(-10, -3.4, -14); hills.scale.set(1.8, 0.7, 1); scene.add(hills);

  const logMat = new THREE.MeshStandardMaterial({ color: 0x6d4620, roughness: 1 });
  const tripod = new THREE.Group();
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2, 6), logMat); leg.position.set(Math.sin(a) * 0.42, 0.9, Math.cos(a) * 0.42); leg.rotation.set(Math.cos(a) * 0.32, 0, -Math.sin(a) * 0.32); tripod.add(leg); }
  scene.add(tripod);
  const camp = new THREE.Group(); camp.position.set(1.6, 0, 1); scene.add(camp);
  for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.9, 8), logMat); l.rotation.z = Math.PI / 2; l.rotation.y = s * 0.5; l.position.y = 0.08; camp.add(l); }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xff9d36, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })); flame.position.y = 0.42; camp.add(flame);

  const probe = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16), new THREE.MeshStandardMaterial({ color: 0xd9cdb0, roughness: 0.5, metalness: 0.15 })); probe.add(hull);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), new THREE.MeshStandardMaterial({ color: 0x65d2d2, emissive: 0x1d6b6b })); lens.position.set(0, 0.05, 0.38); lens.scale.z = 0.5; probe.add(lens);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xff9d36 });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), bulbMat); bulb.position.y = 0.92; probe.add(bulb);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 5), logMat); ant.position.y = 0.72; probe.add(ant);
  for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.25), new THREE.MeshStandardMaterial({ color: 0xb9a98a })); f.position.set(s * 0.58, -0.05, 0); probe.add(f); }
  const jet = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.9, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); jet.rotation.x = Math.PI; jet.position.y = -1.05; probe.add(jet);
  probe.position.y = 1.75; scene.add(probe);

  const flash = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); flash.position.y = 1; scene.add(flash);

  const MAXP = 260, P = { pos: new Float32Array(MAXP * 3), vel: [], life: new Float32Array(MAXP), n: 0 };
  for (let i = 0; i < MAXP; i++) P.vel.push(new THREE.Vector3());
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(P.pos, 3));
  const sparks = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffc35a, size: 0.14, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })); sparks.frustumCulled = false; scene.add(sparks);
  const spawn = (x, y, z, vx, vy, vz, life) => { const i = P.n++ % MAXP; P.pos.set([x, y, z], i * 3); P.vel[i].set(vx, vy, vz); P.life[i] = life; };

  const con = new THREE.Group(); scene.add(con);
  const dots = WORK.map(([x, y]) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfaca4b, transparent: true, opacity: 0 })); m.position.set(x, y + 10, -2); con.add(m); return m; });
  const lineGeo = new THREE.BufferGeometry().setFromPoints(LINKS.flatMap(([a, b]) => [new THREE.Vector3(WORK[a][0], WORK[a][1] + 10, -2), new THREE.Vector3(WORK[b][0], WORK[b][1] + 10, -2)]));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x65d2d2, transparent: true, opacity: 0.8 })); lines.geometry.setDrawRange(0, 0); con.add(lines);

  let t0 = 0, prev = 0, camY = 1.6;
  const liftAt = (t) => (t < 4.5 ? 0 : 0.5 * 2.1 * (t - 4.5) ** 2);
  const runner = loop(() => {
    const t = (performance.now() - t0) / 1000, dt = Math.min(0.1, t - prev); prev = t;
    const y = liftAt(t), shake = t > 3 && t < 4.5 ? 0.025 + (t - 3) * 0.02 : 0;
    probe.position.set((Math.random() - 0.5) * shake, 1.75 + y, 0); probe.rotation.y = t * 0.2;
    jet.material.opacity = t > 2.8 ? (t < 4.5 ? 0.45 : 0.9) : 0; jet.scale.y = 0.85 + Math.sin(t * 40) * 0.15;
    bulbMat.color.set(Math.sin(t * 8) > 0 || t > 3 ? 0xff9d36 : 0x4a2a10);
    flash.material.opacity = t > 3 && t < 3.9 ? (1 - (t - 3) / 0.9) * 0.9 : 0; flash.position.y = 1.4;
    flame.scale.set(1, 0.9 + Math.sin(t * 9) * 0.15, 1); fireLight.intensity = 11 + Math.sin(t * 13) * 2.5;
    tripod.visible = ground.visible = hills.visible = y < 6;
    camY += ((Math.min(1.8 + y * 0.74, 14.5)) - camY) * Math.min(1, dt * 2.6);
    cam.position.set(Math.sin(t * 0.2) * 1.4 + (t > 4.5 ? Math.min(1.5, (t - 4.5) * 0.3) : 0), camY + 0.2, 9); cam.lookAt(0, camY + 0.5, 0);

    if (t > 2.8) for (let k = 0; k < (t < 4.5 ? 2 : 5); k++) spawn(probe.position.x + (Math.random() - 0.5) * 0.2, probe.position.y - 0.7, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 1, -(2 + Math.random() * 3), (Math.random() - 0.5) * 1, 0.4 + Math.random() * 0.5);
    for (let i = 0; i < MAXP; i++) {
      if (P.life[i] <= 0) { P.pos[i * 3 + 1] = -99; continue; }
      P.life[i] -= dt; P.pos[i * 3] += P.vel[i].x * dt; P.pos[i * 3 + 1] += P.vel[i].y * dt; P.pos[i * 3 + 2] += P.vel[i].z * dt;
    }
    pg.attributes.position.needsUpdate = true;

    const c = Math.max(0, Math.min(1, (t - 6) / 2));
    lines.geometry.setDrawRange(0, Math.floor(c * LINKS.length) * 2);
    dots.forEach((d, i) => { d.material.opacity = Math.max(0, Math.min(1, c * (WORK.length + 2) - i)); d.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.2); });
    rd.render(scene, cam);
  });

  return {
    start() { t0 = performance.now(); prev = 0; camY = 1.6; P.life.fill(0); P.n = 0; runner.start(); },
    stop() { runner.stop(); },
    time: () => (performance.now() - t0) / 1000,
  };
}
