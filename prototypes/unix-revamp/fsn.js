/* Navegador fsn en three.js: cada proyecto es un pedestal sobre el suelo, cada sesión un bloque sobre él, y cables luminosos con paquetes de datos unen la raíz con los proyectos. La cámara vuela suave entre pedestales; en error el bloque cae del pedestal y al reparar (reiniciar daemon) se levanta. El modo `mini` pinta solo un pedestal para la ventana de diagnóstico. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { calm, motion as M } from './motion.config.js';

const COLORS = { trabajando: 0x3fa9ff, permiso: 0xffc65c, vacio: 0x8aa0c8, error: 0xff5a6b };
const SKY = 0x060b1c;

/** Jerarquía del File Manager: proyectos → sesiones con su estado y «peso» (altura del bloque). */
export const TREE = [
  { name: 'agent-team-claude', sessions: [{ id: 'revamp', title: 'Revamp UI clásica', st: 'trabajando', load: 0.9 }, { id: 'continua', title: 'CONTINUA', st: 'vacio', load: 0.35 }] },
  { name: 'aima-facturas', sessions: [{ id: 'facturas', title: 'Podrías completar…', st: 'trabajando', load: 0.6 }] },
  { name: 'chizpa', sessions: [{ id: 'chizpa', title: 'Migración de pedidos', st: 'error', load: 0.7 }, { id: 'rea', title: 'usando rea necesito…', st: 'permiso', load: 0.5 }] },
  { name: 'wiwo.center', sessions: [{ id: 'wiwo1', title: 'Landing nueva', st: 'vacio', load: 0.3 }, { id: 'wiwo2', title: 'SEO cornerstone', st: 'vacio', load: 0.45 }, { id: 'equipo', title: 'oye, usando equipo…', st: 'permiso', load: 0.55 }] },
  { name: 'procasarebuild', sessions: [] },
  { name: 'misiones', sessions: [{ id: 'mision', title: 'Paridad visual Talk y Ops', st: 'trabajando', load: 0.8 }] },
];
const MINI = [{ name: 'chizpa', sessions: [{ id: 'm0', title: 'migrate', st: 'error', load: 0.8 }, { id: 'm1', title: 'seed', st: 'vacio', load: 0.4 }, { id: 'm2', title: 'api', st: 'trabajando', load: 0.6 }] }];

/** Sprite con texto monoespaciado sobre una placa oscura, para rotular pedestales. */
function label(text, { size = 1.1, color = '#cfe0ff' } = {}) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(6,11,28,.85)'; g.fillRect(0, 0, 512, 96); g.strokeStyle = '#9fc0ff'; g.lineWidth = 4; g.strokeRect(2, 2, 508, 92);
  g.fillStyle = color; g.font = '600 38px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text.slice(0, 22), 256, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(size * 5.3, size, 1); s.renderOrder = 5;
  return s;
}

/** Caja fina entre dos puntos del suelo: tramo de cable. */
function cableSeg(a, b, mat) {
  const len = a.distanceTo(b), m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, len), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5); m.lookAt(b); return m;
}

/**
 * Crea el paisaje fsn dentro de `canvas`.
 * @param {HTMLCanvasElement} canvas Lienzo destino.
 * @param {{mini?: boolean, tree?: typeof TREE, onSelect?: (id: string) => void, onOpen?: (id: string) => void}} [opts] Modo reducido, jerarquía real (proyectos → sesiones) y callbacks.
 * @returns {object} Control: setActive, setSelected, setState, flyHome, flyTo, resize, dispose.
 */
export function createFsn(canvas, { mini = false, onSelect, onOpen, tree } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setClearColor(SKY);
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(SKY, mini ? 24 : 46, mini ? 46 : 90);
  const cam = new THREE.PerspectiveCamera(mini ? 38 : 40, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2a4a, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(-10, 22, 14); scene.add(sun);

  const data = mini ? MINI : (tree ?? TREE);
  const plastic = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.42, metalness: 0.05 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: 0x0a1330, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);
  const grid = new THREE.GridHelper(120, 60, 0x2b4a8c, 0x15244a); grid.position.y = 0; scene.add(grid);

  /* raíz */
  const cols = mini ? 1 : 3, dx = 9.5, dz = 9, rootZ = -9;
  const slabGeo = new THREE.BoxGeometry(7, 0.5, 5.4);
  const cableMat = new THREE.MeshBasicMaterial({ color: 0x3fa9ff }), cableErr = new THREE.MeshBasicMaterial({ color: 0xff5a6b });
  const packetMat = new THREE.MeshBasicMaterial({ color: 0xe8f4ff });
  const nodes = new Map(), pedestals = [], packets = [];
  let root = null;
  if (!mini) {
    root = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.7, 4.4), plastic(0x5b6f9c)); root.position.set(0, 0.35, rootZ); scene.add(root);
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), plastic(0x7d97d2)); cube.position.set(0, 1.8, rootZ); cube.rotation.y = Math.PI / 5; scene.add(cube);
    const lab = label('/usr/people', { size: 1 }); lab.position.set(0, 3.9, rootZ); scene.add(lab);
  }

  data.forEach((p, i) => {
    const x = mini ? 0 : ((i % cols) - (cols - 1) / 2) * dx, z = mini ? 0 : 2 + Math.floor(i / cols) * dz;
    const slab = new THREE.Mesh(slabGeo, plastic(p.sessions.length ? 0x6a7fae : 0x3d4a6b)); slab.position.set(x, 0.25, z); scene.add(slab);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo), new THREE.LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0.5 })); edge.position.copy(slab.position); scene.add(edge);
    const lab = label(p.name, { size: mini ? 0.7 : 0.95 }); lab.position.set(x, 0.3, z + 3.5); scene.add(lab);
    const ped = { name: p.name, x, z, slab };
    pedestals.push(ped);
    /* cable en ángulo recto desde la raíz */
    if (!mini) {
      const a = new THREE.Vector3(0, 0.1, rootZ + 2.2), b = new THREE.Vector3(0, 0.1, z - 4.1 + 0.1), c = new THREE.Vector3(x, 0.1, z - 4.1 + 0.1), d = new THREE.Vector3(x, 0.1, z - 2.7);
      const path = [a, b, c, d]; for (let s = 0; s < 3; s++) scene.add(cableSeg(path[s], path[s + 1], p.name === 'chizpa' ? cableErr : cableMat));
      const pk = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), packetMat); scene.add(pk); packets.push({ pk, path, off: Math.random(), speed: 0.06 + Math.random() * 0.05, lens: [a.distanceTo(b), b.distanceTo(c), c.distanceTo(d)] });
    }
    p.sessions.forEach((s, j) => {
      const h = 0.9 + s.load * 2.4, bx = x - 2.4 + (j % 4) * 1.6, bz = z - 0.6 + Math.floor(j / 4) * 1.7;
      const mat = plastic(COLORS[s.st]); mat.emissive = new THREE.Color(COLORS[s.st]); mat.emissiveIntensity = s.st === 'trabajando' ? 0.35 : 0.12;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.15, h, 1.15), mat); mesh.position.set(bx, 0.5 + h / 2, bz); scene.add(mesh);
      const n = { ...s, project: p.name, mesh, mat, h, home: mesh.position.clone(), fall: 0, fallTo: s.st === 'error' ? 1 : 0, st: s.st };
      mesh.userData.id = s.id; nodes.set(s.id, n);
    });
  });
  if (mini) { const n = nodes.get('m0'); n.fall = 0; n.fallTo = 0; }

  const ring = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffc65c })); ring.visible = false; scene.add(ring);
  const pick = label('', { size: 0.8 }); pick.visible = false; scene.add(pick);

  /* controles y vuelo */
  const controls = new OrbitControls(cam, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI / 2.15; controls.minDistance = 4; controls.maxDistance = 60; controls.enablePan = !mini; controls.enableZoom = !mini; controls.enableRotate = !mini;
  const HOME = mini ? { p: new THREE.Vector3(5.6, 4.6, 7.6), t: new THREE.Vector3(0, 1.4, 0) } : { p: new THREE.Vector3(0, 27, 41), t: new THREE.Vector3(0, 0, 3) };
  cam.position.copy(HOME.p); controls.target.copy(HOME.t); controls.update();
  let fly = null;
  /** Vuelo de cámara con arco: sube un poco a mitad de camino y llega suave. */
  function flyTo(p, t) {
    if (calm()) { cam.position.copy(p); controls.target.copy(t); controls.update(); fly = null; return; }
    fly = { t0: performance.now(), p0: cam.position.clone(), t0v: controls.target.clone(), p, t };
  }
  const homeV = () => flyTo(HOME.p, HOME.t);

  let selected = null, active = false, raf = 0, last = 0;
  function setSelected(id, { fly: doFly = true } = {}) {
    selected = nodes.get(id) ?? null;
    ring.visible = pick.visible = !!selected && !mini;
    if (!selected) return;
    pick.material.map.dispose();
    const fresh = label(selected.title, { size: 0.8 }); pick.material.map = fresh.material.map; pick.material.needsUpdate = true;
    if (doFly && !mini) {
      const t = selected.home.clone(); t.y = 1;
      flyTo(t.clone().add(new THREE.Vector3(5, 8 + M.fly.lift, 11)), t);
    }
  }
  /** Estado del bloque: si pasa a error cae del pedestal, si se repara vuelve a subir. */
  function setState(id, st) {
    const n = nodes.get(id); if (!n) return;
    n.st = st; n.mat.color.setHex(COLORS[st]); n.mat.emissive.setHex(COLORS[st]); n.mat.emissiveIntensity = st === 'trabajando' ? 0.35 : 0.12; n.fallTo = st === 'error' ? 1 : 0;
    if (calm()) n.fall = n.fallTo;
  }

  /* selección con clic (sin arrastre) y doble clic */
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let down = null;
  const hit = (e) => { const r = canvas.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, cam); return ray.intersectObjects([...nodes.values()].map((n) => n.mesh))[0]?.object.userData.id; };
  if (!mini) {
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; const id = hit(e); if (id) { setSelected(id); onSelect?.(id); } });
    canvas.addEventListener('dblclick', (e) => { const id = hit(e); if (id) onOpen?.(id); });
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(canvas);

  const ease = (x) => 1 - Math.pow(1 - x, 3);
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (fly) {
      const u = Math.min((now - fly.t0) / M.fly.ms, 1), e = ease(u);
      cam.position.lerpVectors(fly.p0, fly.p, e); cam.position.y += Math.sin(u * Math.PI) * 2.2;
      controls.target.lerpVectors(fly.t0v, fly.t, e); if (u >= 1) fly = null;
    }
    controls.update();
    const still = calm();
    for (const n of nodes.values()) {
      const d = n.fallTo - n.fall; n.fall += still ? d : d * Math.min(1, dt * (n.fallTo ? 3 : 2.4) / (n.fallTo ? M.core.fall : M.restart.rise) * 1.2);
      const f = n.fall;
      n.mesh.position.set(n.home.x + f * 1.9, n.home.y - f * (n.h / 2 - 0.15) - Math.sin(f * Math.PI) * 0.2, n.home.z + f * 2.6);
      n.mesh.rotation.set(f * 0.4, 0, -f * 1.45);
      if (n.st === 'trabajando' && !still) n.mat.emissiveIntensity = 0.3 + Math.sin(now / 420 + n.home.x) * 0.12;
    }
    if (selected && ring.visible) {
      ring.position.copy(selected.mesh.position); ring.rotation.copy(selected.mesh.rotation); ring.scale.set(1.45, selected.h + 0.3, 1.45);
      pick.position.set(selected.mesh.position.x, selected.mesh.position.y + selected.h / 2 + 1.1, selected.mesh.position.z);
    }
    if (!still) for (const k of packets) {
      const total = k.lens.reduce((a, b) => a + b, 0); let s = ((now / 1000) * k.speed * 10 + k.off * total) % total, i = 0;
      while (s > k.lens[i]) { s -= k.lens[i]; i++; }
      k.pk.position.lerpVectors(k.path[i], k.path[i + 1], s / k.lens[i]); k.pk.position.y = 0.25;
    }
    if (mini && !still) scene.rotation.y = Math.sin(now / 3200) * 0.18;
    renderer.render(scene, cam);
  }

  return {
    nodes,
    /** Activa o pausa el render (solo se dibuja cuando el lienzo está visible). */
    setActive(on) { if (on === active) return; active = on; cancelAnimationFrame(raf); if (on) { resize(); last = performance.now(); raf = requestAnimationFrame(frame); } },
    setSelected, setState, flyHome: homeV, resize,
    flyToSelected() { if (selected) setSelected(selected.id); },
    reset() { for (const n of nodes.values()) { n.fall = n.fallTo = 0; } },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); },
  };
}
