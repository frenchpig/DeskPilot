/* Ship it de la piel Aero: una pompa gigante se infla con la gota dentro, se suelta del césped, asciende entre nubes y revienta en un chorro de burbujas de arcoíris. */
import * as THREE from 'three';
import { makeStage } from './drop.js';
import { glassMaterial, fresnelMaterial } from './glass.js';
import { createDrop } from './mascot.js';
import { calm, motion as M } from './motion.config.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const smooth = (x) => x * x * (3 - 2 * x);

/** Nube: racimo de esferas blandas. */
function cloud() {
  const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.93, depthWrite: false });
  const n = 5 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(rnd(1.1, 2), 14, 10), mat);
    s.position.set((i - n / 2) * 1.3 + rnd(-0.3, 0.3), rnd(-0.2, 0.5) * (i % 2 ? 1 : 0.4), rnd(-0.4, 0.4)); s.scale.y = 0.62; g.add(s);
  }
  return g;
}

/** Rayos de sol: abanico de triángulos aditivos que gira despacio. */
function sunRays() {
  const n = 14, pts = [], g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 0.45) / n) * Math.PI * 2;
    pts.push(0, 0, 0, Math.cos(a) * 40, Math.sin(a) * 40, 0, Math.cos(b) * 40, Math.sin(b) * 40, 0);
  }
  const rayGeo = new THREE.BufferGeometry(); rayGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const mesh = new THREE.Mesh(rayGeo,new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  g.add(mesh);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,230,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.set(18, 18, 1); g.add(glow);
  g.userData.rays = mesh; return g;
}

/** Escena del lanzamiento. Devuelve start/stop/time para el HUD. */
export function createLaunchScene(canvas) {
  const { r, scene, camera, env } = makeStage(canvas, { fov: 40, z: 10, y: 1.4 });
  scene.add(camera);

  const sky = new THREE.Mesh(new THREE.PlaneGeometry(130, 90), new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false, uniforms: { uAlt: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float uAlt; varying vec2 vUv; void main(){ vec3 lo = mix(vec3(.88,.97,1.), vec3(.6,.85,.97), uAlt); vec3 hi = mix(vec3(.36,.72,.95), vec3(.3,.6,.92), uAlt); vec3 c = mix(lo, hi, smoothstep(.1,1.,vUv.y)); gl_FragColor = vec4(c,1.); }',
  }));
  sky.position.z = -62; sky.renderOrder = -10; camera.add(sky);
  const sun = sunRays(); sun.position.set(14, 8, -58); sun.renderOrder = -9; camera.add(sun);

  const hillMat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, envMap: env, envMapIntensity: 0.4 });
  const hill1 = new THREE.Mesh(new THREE.SphereGeometry(30, 48, 24), hillMat(0x66c852)); hill1.position.set(-12, -31, -8); scene.add(hill1);
  const hill2 = new THREE.Mesh(new THREE.SphereGeometry(26, 48, 24), hillMat(0x92df78)); hill2.position.set(16, -26.6, -16); scene.add(hill2);
  const top = (x, z) => -31 + Math.sqrt(Math.max(0, 900 - (x + 12) ** 2 - (z + 8) ** 2));

  const BLADES = 280, blades = new THREE.InstancedMesh(new THREE.ConeGeometry(0.07, 0.7, 4), new THREE.MeshStandardMaterial({ color: 0x3fae35, roughness: 0.8 }), BLADES);
  const bladeData = Array.from({ length: BLADES }, () => { const x = rnd(-10, 10), z = rnd(-6, 4); return { x, z, y: top(x, z) + 0.28, ph: rnd(0, 6.28), s: rnd(0.7, 1.5) }; });
  scene.add(blades);
  const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), 40);
  for (let i = 0; i < 40; i++) { const x = rnd(-9, 9), z = rnd(-5, 3); flowers.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, top(x, z) + 0.5, z)); flowers.setColorAt(i, new THREE.Color().setHSL(i % 2 ? 0.14 : 0.95, 0.9, 0.7)); }
  scene.add(flowers);

  const wand = new THREE.Group();
  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 10, 36), new THREE.MeshStandardMaterial({ color: 0xeaf6ff, metalness: 0.7, roughness: 0.25, envMap: env }));
  ringMesh.position.y = 1.35; const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.7, 8), ringMesh.material); stick.position.y = 0.45;
  wand.add(ringMesh, stick); wand.position.set(0, top(0, 0) - 0.1, 0); scene.add(wand);

  const clouds = Array.from({ length: 14 }, (_, i) => { const c = cloud(); c.position.set(rnd(-20, 20), 4 + i * 3.4, rnd(-30, -9)); c.userData.sp = rnd(0.1, 0.4); scene.add(c); return c; });

  const balloon = new THREE.Group(); scene.add(balloon);
  const film = new THREE.Mesh(new THREE.SphereGeometry(1.7, 48, 32), glassMaterial(env, 0xc8f0ff, 0.2)); film.renderOrder = 3;
  const rim = new THREE.Mesh(new THREE.SphereGeometry(1.72, 48, 32), fresnelMaterial(0xd6f4ff, 1.9, 1.5)); rim.renderOrder = 4;
  balloon.add(film, rim);
  const drop = createDrop(env, { extras: false }); drop.setMood('running'); drop.group.scale.setScalar(0.62); drop.group.position.y = -0.35; balloon.add(drop.group);

  const POOL = 70, pool = Array.from({ length: POOL }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(i / POOL, 0.75, 0.75), transparent: true, opacity: 0.5, depthWrite: false }));
    m.visible = false; m.userData = { v: new THREE.Vector3(), life: 0, s: 0 }; scene.add(m); return m;
  });
  let poolI = 0, burst = false;
  const emit = (p, v, s) => { const m = pool[poolI++ % POOL], u = m.userData; m.position.copy(p); u.v.copy(v); u.s = s; u.life = 0; m.scale.setScalar(s); m.visible = true; };

  let raf = 0, t0 = 0, running = false, last = 0;
  const T = M.scene;
  const time = () => (calm() ? T.popAt + 1 : (performance.now() - t0) / 1000);

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = time();
    const inflate = smooth(Math.min(1, t / T.inflate)), ascend = Math.max(0, Math.min(t, T.popAt) - T.release);
    const by = 1.7 + (t < T.release ? 0 : 1.4 * ascend * ascend) + (t < T.inflate ? (1 - inflate) * -0.8 : 0);
    const strain = t > T.inflate && t < T.release ? Math.sin(t * 40) * 0.012 * (t - T.inflate) : 0;
    const wob = 1 + Math.sin(t * 5) * 0.03 * (1 - inflate * 0.7);
    balloon.position.set(Math.sin(t * 0.9) * (ascend > 0 ? 0.5 : 0.05), by, 0);
    balloon.scale.set(Math.max(0.04, inflate) * wob + strain, Math.max(0.04, inflate) / wob + strain, Math.max(0.04, inflate));
    balloon.visible = t < T.popAt;
    drop.tick(t * (1 + ascend * 0.2), calm());
    wand.visible = t < T.release + 1.2; wand.position.y = top(0, 0) - 0.1 - Math.max(0, ascend) * 2;

    if (t > T.release && t < T.popAt && Math.random() < 0.55) {
      emit(balloon.position.clone().add(new THREE.Vector3(rnd(-1.2, 1.2), -1.5, rnd(-0.5, 0.5))), new THREE.Vector3(rnd(-0.3, 0.3), rnd(-1.5, -0.4), 0), rnd(0.08, 0.2));
    }
    if (t >= T.popAt && !burst) {
      burst = true;
      for (let i = 0; i < POOL; i++) {
        const a = rnd(0, 6.28), b = rnd(-1, 1), sp = rnd(2, 7);
        emit(balloon.position.clone(), new THREE.Vector3(Math.cos(a) * sp * (1 - Math.abs(b) * 0.5), b * sp + 1, Math.sin(a) * sp * 0.6), rnd(0.12, 0.5));
      }
      drop.group.removeFromParent(); drop.group.position.set(0, 0, 0); drop.group.scale.setScalar(0.62); scene.add(drop.group);
    }
    if (t >= T.popAt) drop.group.position.set(balloon.position.x, balloon.position.y - Math.min(1, (t - T.popAt) * 0.5) * 2.4 + Math.sin(t * 1.6) * 0.06, 0);
    for (const m of pool) {
      if (!m.visible) continue;
      const u = m.userData; u.life += dt; m.position.addScaledVector(u.v, dt); u.v.multiplyScalar(1 - dt * (burst ? 1.4 : 0.2)); u.v.y += dt * (burst ? 0.5 : 0.7);
      const fade = Math.max(0, 1 - u.life / (burst ? 2.6 : 2)); m.scale.setScalar(u.s * (0.4 + fade * 0.6)); m.material.opacity = 0.5 * fade;
      if (fade <= 0) m.visible = false;
    }

    camera.position.y = 1.4 + (by - 1.7); camera.position.x = Math.sin(t * 0.3) * 0.3; camera.lookAt(0, camera.position.y + 0.2, 0);
    sky.material.uniforms.uAlt.value = Math.min(1, Math.max(0, by - 1.7) / 36);
    sun.userData.rays.rotation.z = t * 0.05;
    for (const c of clouds) { c.position.x += c.userData.sp * dt * (calm() ? 0 : 1); if (c.position.x > 26) c.position.x = -26; }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < BLADES; i++) {
      const b = bladeData[i]; e.set(0, b.ph, Math.sin(t * 2 + b.ph) * 0.12 * (calm() ? 0 : 1)); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(1, b.s, 1)); blades.setMatrixAt(i, m4);
    }
    blades.instanceMatrix.needsUpdate = true;
    r.render(scene, camera);
  };

  return {
    /** Reinicia la animación y empieza a renderizar. */
    start() {
      t0 = performance.now(); last = t0; burst = false;
      for (const m of pool) m.visible = false;
      if (drop.group.parent !== balloon) { drop.group.removeFromParent(); balloon.add(drop.group); drop.group.position.set(0, -0.35, 0); }
      cancelAnimationFrame(raf); running = true; raf = requestAnimationFrame(frame);
    },
    /** Detiene el render. */
    stop() { running = false; cancelAnimationFrame(raf); },
    /** Segundos desde el inicio (lo consulta el HUD). */
    time() { return running ? time() : 0; },
  };
}
