/* Escenas 3D renderizadas como celdas de terminal: three.js dibuja a baja resolución y cada celda se convierte en un carácter (rampa por luminancia, color del píxel).
   Error: un icosaedro de esquirlas que estalla y se recompone. Ship it: cohete con llama, humo, estrellas y seguimiento de cámara. */
import * as THREE from 'three';
import { animate } from 'anime';

const RAMP = ' .·:;=+*#%@';
const CELL_W = 8, CELL_H = 13, SS = 2;
const noise = ['█', '▓', '▒', '░', '╳', '#', '%', '&', '@', '0', '1'];
const calm = () => document.body.dataset.motion === 'none';

/**
 * Vista ASCII: renderiza `scene` en un WebGL oculto y pinta los caracteres en `canvas`.
 * @param {HTMLCanvasElement} canvas destino (cols*8 × rows*13)
 * @param {number} cols columnas de celdas
 * @param {number} rows filas de celdas
 */
function createAsciiView(canvas, cols, rows) {
  const gl = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
  const W = cols * SS, H = rows * SS;
  gl.setSize(W, H, false); gl.setPixelRatio(1); gl.setClearColor(0x000000, 1);
  const g = canvas.getContext('2d');
  canvas.width = cols * CELL_W; canvas.height = rows * CELL_H;
  const px = new Uint8Array(W * H * 4);
  const ctx = gl.getContext();

  /** Pinta un fotograma; `glitch` (0..1) sustituye celdas por ruido y desplaza filas. */
  function draw(scene, camera, { glitch = 0, bg = '#070b09', dim = 1 } = {}) {
    gl.render(scene, camera);
    ctx.readPixels(0, 0, W, H, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
    g.fillStyle = bg; g.fillRect(0, 0, canvas.width, canvas.height);
    g.font = `${CELL_H - 1}px 'JetBrains Mono', monospace`; g.textBaseline = 'top';
    for (let y = 0; y < rows; y++) {
      const shift = glitch > 0 && Math.random() < glitch * 0.18 ? Math.round((Math.random() - 0.5) * 8 * glitch) : 0;
      for (let x = 0; x < cols; x++) {
        let r = 0, gr = 0, b = 0;
        for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
          const i = (((rows - 1 - y) * SS + sy) * W + x * SS + sx) * 4; // readPixels devuelve la imagen invertida
          r += px[i]; gr += px[i + 1]; b += px[i + 2];
        }
        r /= SS * SS; gr /= SS * SS; b /= SS * SS;
        const lum = Math.max(r, gr, b) / 255;
        if (lum < 0.06) continue;
        let ch = RAMP[Math.min(RAMP.length - 1, Math.floor(lum * RAMP.length * 1.15))];
        if (glitch > 0 && Math.random() < glitch * 0.05) ch = noise[Math.floor(Math.random() * noise.length)];
        const k = Math.min(1, 0.4 + lum) * dim;
        g.fillStyle = `rgb(${Math.min(255, r * k * 1.6) | 0},${Math.min(255, gr * k * 1.6) | 0},${Math.min(255, b * k * 1.6) | 0})`;
        g.fillText(ch, (x + shift) * CELL_W, y * CELL_H);
      }
    }
  }
  return { draw, gl, aspect: (cols * CELL_W) / (rows * CELL_H) };
}

/** Frecuencia máxima de repintado de las vistas ASCII. */
const FPS = 24;
function loop(update) {
  let on = false, raf = 0, last = 0;
  const frame = (now) => {
    if (!on) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || now - last < 1000 / FPS) return;
    last = now; update(now / 1000);
  };
  return {
    start() { if (!on) { on = true; raf = requestAnimationFrame(frame); } },
    stop() { on = false; cancelAnimationFrame(raf); },
  };
}

/* ───────── ERROR: icosaedro de esquirlas ───────── */
const SHARD_VERT = `
  uniform float explode, time; attribute vec3 center; varying vec3 vN; varying float vH;
  float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  mat3 rot(vec3 a, float t) { a = normalize(a); float s = sin(t), c = cos(t), o = 1.0 - c;
    return mat3(o*a.x*a.x+c, o*a.x*a.y-a.z*s, o*a.z*a.x+a.y*s, o*a.x*a.y+a.z*s, o*a.y*a.y+c, o*a.y*a.z-a.x*s, o*a.z*a.x-a.y*s, o*a.y*a.z+a.x*s, o*a.z*a.z+c); }
  void main() {
    float k = h(center);
    vec3 p = position - center;
    p = rot(vec3(k, 1.0 - k, 0.5), explode * (1.0 + k * 3.0) * 1.6 + sin(time * 0.8 + k * 6.0) * 0.1 * explode) * p;
    p += center * (1.0 + explode * (0.4 + k * 0.9)) + normalize(center) * sin(time * 1.3 + k * 9.0) * 0.05 * explode;
    vN = normalMatrix * normal; vH = k;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;
const SHARD_FRAG = `
  uniform vec3 tint; uniform float glow; varying vec3 vN; varying float vH;
  void main() {
    vec3 n = normalize(vN);
    float d = max(dot(n, normalize(vec3(0.5, 0.8, 0.7))), 0.0);
    float rim = pow(1.0 - abs(n.z), 2.0);
    float l = 0.12 + d * 0.7 + rim * 0.35 + glow * 0.15 * vH;
    gl_FragColor = vec4(tint * l, 1.0);
  }`;

/**
 * Escena de error: el núcleo estalla en esquirlas (`crash`) y se recompone en verde (`repair`).
 * @param {HTMLCanvasElement} canvas 368×286 (46×22 celdas)
 * @returns {{crash(): void, repair(): void, setActive(on: boolean): void}}
 */
export function createErrorScene(canvas) {
  const view = createAsciiView(canvas, 46, 22);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(38, view.aspect, 0.1, 50); cam.position.set(0, 0, 4.2);
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const n = geo.attributes.position.count, centers = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const a = geo.attributes.position, c = [0, 1, 2].reduce((s, k) => s.add(new THREE.Vector3().fromBufferAttribute(a, i + k)), new THREE.Vector3()).multiplyScalar(1 / 3);
    for (let k = 0; k < 3; k++) centers.set([c.x, c.y, c.z], (i + k) * 3);
  }
  geo.setAttribute('center', new THREE.BufferAttribute(centers, 3));
  geo.computeVertexNormals();
  const st = { explode: 0, glitch: 0, hue: 1, time: 0, ember: 0 };
  const mat = new THREE.ShaderMaterial({ vertexShader: SHARD_VERT, fragmentShader: SHARD_FRAG, uniforms: { explode: { value: 0 }, time: { value: 0 }, tint: { value: new THREE.Color(1, 0.33, 0.47) }, glow: { value: 0 } } });
  const mesh = new THREE.Mesh(geo, mat); scene.add(mesh);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), new THREE.MeshBasicMaterial({ color: 0xff5577 }));
  scene.add(core);

  const RED = new THREE.Color(1, 0.33, 0.47), GREEN = new THREE.Color(0, 1, 0.61);
  const runner = loop((t) => {
    st.time = t;
    mat.uniforms.time.value = t;
    mat.uniforms.explode.value = st.explode + (st.hue < 0.5 ? 0 : 0.08 * Math.sin(t * 1.4));
    mat.uniforms.tint.value.copy(RED).lerp(GREEN, 1 - st.hue);
    mat.uniforms.glow.value = st.hue;
    core.material.color.copy(RED).lerp(GREEN, 1 - st.hue);
    core.scale.setScalar(0.7 + 0.3 * Math.sin(t * 5) * st.hue + (1 - st.hue) * 0.3);
    const spin = calm() ? 0 : t;
    mesh.rotation.set(0.35, spin * 0.5, 0); core.rotation.set(spin, spin * 1.3, 0);
    view.draw(scene, cam, { glitch: st.glitch, bg: st.hue > 0.5 ? '#0d0508' : '#07120d', dim: 1 });
  });

  return {
    crash() {
      st.hue = 1; st.explode = 0;
      animate(st, { explode: [{ to: 0.9, duration: 420, ease: 'outExpo' }, { to: 0.6, duration: 1400, ease: 'inOutSine' }], glitch: [{ to: 1, duration: 120 }, { to: 0.15, duration: 900, ease: 'outQuad' }] });
    },
    repair() {
      animate(st, { explode: { to: 0, duration: 900, ease: 'inOutExpo' }, hue: { to: 0, duration: 700 }, glitch: { to: 0, duration: 300 } });
    },
    setActive(on) {
      if (on) { st.hue = 1; st.explode = 0.0; runner.start(); } else runner.stop();
    },
  };
}

/* ───────── SHIP IT: cohete ───────── */
const PARTICLE_VERT = `
  attribute float size; attribute vec3 col; varying vec3 vC; uniform float scale;
  void main() { vC = col; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`;
const PARTICLE_FRAG = `varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC * (1.0 - d * 1.2), 1.0); }`;
const MAX_P = 320;

/**
 * Escena de lanzamiento: cuenta atrás en la rampa, ignición, despegue con seguimiento de cámara y crucero entre estrellas.
 * @param {HTMLCanvasElement} canvas 720×442 (90×34 celdas)
 * @returns {{start(): void, stop(): void, time(): number}}
 */
export function createLaunchScene(canvas) {
  const view = createAsciiView(canvas, 90, 34);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(42, view.aspect, 0.1, 200);
  scene.add(new THREE.AmbientLight(0x9fe8c8, 0.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(3, 5, 4); scene.add(sun);

  const rocket = new THREE.Group();
  const body = new THREE.MeshLambertMaterial({ color: 0xd3efe2 }), accent = new THREE.MeshLambertMaterial({ color: 0x00ff9c }), red = new THREE.MeshLambertMaterial({ color: 0xff5577 });
  const add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); rocket.add(m); return m; };
  add(new THREE.CylinderGeometry(0.4, 0.42, 1.9, 20), body, 0, 0.95, 0);
  add(new THREE.ConeGeometry(0.4, 0.85, 20), red, 0, 2.32, 0);
  add(new THREE.CylinderGeometry(0.43, 0.43, 0.16, 20), accent, 0, 1.55, 0);
  add(new THREE.CylinderGeometry(0.43, 0.43, 0.16, 20), accent, 0, 0.35, 0);
  add(new THREE.SphereGeometry(0.17, 12, 8), new THREE.MeshBasicMaterial({ color: 0x00d4ff }), 0, 1.15, 0.38);
  add(new THREE.CylinderGeometry(0.3, 0.2, 0.3, 14), new THREE.MeshLambertMaterial({ color: 0x5d8572 }), 0, -0.15, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2, fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.5), accent);
    fin.position.set(Math.sin(a) * 0.55, 0.2, Math.cos(a) * 0.55); fin.rotation.y = a; fin.rotation.x = 0; rocket.add(fin);
  }
  scene.add(rocket);

  const pad = new THREE.GridHelper(40, 40, 0x1f8f63, 0x123326); pad.position.y = -0.3; scene.add(pad);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5, 0.18), new THREE.MeshLambertMaterial({ color: 0x1f8f63 })); tower.position.set(-1.5, 2.2, 0); scene.add(tower);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.1), new THREE.MeshLambertMaterial({ color: 0x1f8f63 })); arm.position.set(-0.95, 1.6, 0); scene.add(arm);

  const starGeo = new THREE.BufferGeometry(), sp = new Float32Array(500 * 3);
  for (let i = 0; i < 500; i++) sp.set([(Math.random() - 0.5) * 80, Math.random() * 140, -10 - Math.random() * 40], i * 3);
  starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x5d8572, size: 0.16 })));

  const P = { pos: new Float32Array(MAX_P * 3), col: new Float32Array(MAX_P * 3), size: new Float32Array(MAX_P), vel: [], life: new Float32Array(MAX_P), max: new Float32Array(MAX_P), smoke: new Uint8Array(MAX_P), n: 0 };
  for (let i = 0; i < MAX_P; i++) P.vel.push(new THREE.Vector3());
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(P.pos, 3)); pg.setAttribute('col', new THREE.BufferAttribute(P.col, 3)); pg.setAttribute('size', new THREE.BufferAttribute(P.size, 1));
  const pm = new THREE.ShaderMaterial({ vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG, uniforms: { scale: { value: 68 / (2 * Math.tan((42 * Math.PI) / 360)) } }, blending: THREE.AdditiveBlending, depthTest: false, transparent: true });
  const pts = new THREE.Points(pg, pm); pts.frustumCulled = false; scene.add(pts);

  const spawn = (x, y, z, vx, vy, vz, life, size, smoke) => {
    const i = P.n++ % MAX_P;
    P.pos.set([x, y, z], i * 3); P.vel[i].set(vx, vy, vz); P.life[i] = P.max[i] = life; P.size[i] = size; P.smoke[i] = smoke ? 1 : 0;
  };
  const camState = { y: 1.2 };
  let t0 = 0, prevT = 0, shake = 0;
  const ryAt = (t) => (t < 4.5 ? 0 : 0.5 * 1.7 * (t - 4.5) ** 2);

  const runner = loop(() => {
    const t = (performance.now() - t0) / 1000, dt = Math.min(0.1, t - prevT); prevT = t;
    const ry = ryAt(t);
    shake = t > 3 && t < 4.5 ? 0.02 + (t - 3) * 0.02 : t >= 4.5 ? 0.012 : 0;
    rocket.position.set((Math.random() - 0.5) * shake, ry + (t > 3 && t < 4.5 ? Math.random() * 0.02 : 0), 0);
    camState.y += ((ry * 0.78 + 1.4) - camState.y) * Math.min(1, dt * 3);
    cam.position.set(Math.sin(t * 0.18) * 1.2 + (t > 4.5 ? Math.min(1.8, (t - 4.5) * 0.3) : 0), camState.y + 0.8, 8.2);
    cam.lookAt(0, camState.y + 0.9, 0);
    pad.visible = tower.visible = arm.visible = ry < 22;
    arm.position.x = t > 4.2 ? -0.95 - Math.min(1, (t - 4.2) * 2) * 0.5 : -0.95;

    if (t > 2.6) for (let k = 0; k < (t < 4.5 ? 3 : 6); k++) {
      const burn = t < 4.5 ? 0.45 : 1;
      spawn(rocket.position.x + (Math.random() - 0.5) * 0.16, ry - 0.3, (Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.7, -(2.4 + Math.random() * 3.4) * burn, (Math.random() - 0.5) * 0.7, 0.35 + Math.random() * 0.45, 0.55 + Math.random() * 0.5, false);
    }
    if (t > 2.6 && t < 8 && ry < 7) for (let k = 0; k < 2; k++) {
      const a = Math.random() * Math.PI * 2, s = 1.2 + Math.random() * 1.8;
      spawn(Math.cos(a) * 0.3, -0.25, Math.sin(a) * 0.3, Math.cos(a) * s, 0.25 + Math.random() * 0.4, Math.sin(a) * s, 1.2 + Math.random(), 0.9 + Math.random() * 0.8, true);
    }
    for (let i = 0; i < MAX_P; i++) {
      if (P.life[i] <= 0) { P.size[i] = 0; continue; }
      P.life[i] -= dt;
      const v = P.vel[i], k = Math.max(0, P.life[i] / P.max[i]);
      P.pos[i * 3] += v.x * dt; P.pos[i * 3 + 1] += v.y * dt; P.pos[i * 3 + 2] += v.z * dt;
      if (P.smoke[i]) { P.col.set([0.32 * k, 0.5 * k, 0.4 * k], i * 3); v.multiplyScalar(0.97); }
      else P.col.set([1.0 * k + 0.2, (0.35 + 0.65 * k) * k, 0.1 * k * k], i * 3);
    }
    pg.attributes.position.needsUpdate = pg.attributes.col.needsUpdate = pg.attributes.size.needsUpdate = true;
    view.draw(scene, cam, { bg: '#070b09', dim: 1 });
  });

  return {
    start() {
      t0 = performance.now(); prevT = 0; camState.y = 1.4; P.life.fill(0); P.size.fill(0); P.n = 0;
      runner.start();
    },
    stop() { runner.stop(); },
    time: () => (performance.now() - t0) / 1000,
  };
}
