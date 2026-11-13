/**
 * Atmósfera del Mundo Aero: nenúfares con flores, ondas, burbujas ascendentes, orbes de cristal, brillos sobre el agua,
 * mariposas y gaviotas, islas flotantes con palmeras y un arco iris. Complementa el cielo/laguna de `world-sky.ts` y el
 * ambiente base de `unix/world-ambient.ts` sin duplicarlos. Mallas instanciadas, determinista y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerSkin, TowerSkinArgs, WiresFx, WiresArgs, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

type Three = typeof ThreeNs;
type Own = WorldFxArgs['own'];
/** Animador parcial: `t` es el reloj ya acelerado/frenado y `on` vale 0 en reposo (calm) y 1 en movimiento. */
type Step = (t: number, on: number) => void;

const PADS = 26;
const RIPPLES = 12;
const BUBBLES = 46;
const ORBS = 7;
const SPARKLES = 110;
const FLYERS = 14;
const GULLS_FROM = 9;
const ISLANDS = 5;
const TAU = Math.PI * 2;

/** Pseudoaleatorio determinista en [0,1). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Ritmo del mundo: más rápido con trabajo, lento en fallo y detenido en reposo. */
function pace(busy: number, error: boolean, calm: boolean): number {
  if (calm) return 0;
  return error ? 0.25 : 1 + Math.min(busy, 4) * 0.35;
}

/**
 * Crea una malla instanciada, sin recorte por frustum, registrada para liberarse con la escena.
 *
 * @param usesColor si cada instancia lleva color propio.
 */
function instanced(THREE: Three, root: ThreeNs.Object3D, own: Own, geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, n: number, usesColor = false): ThreeNs.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.frustumCulled = false;
  if (usesColor) mesh.setColorAt(0, new THREE.Color(0xffffff));
  root.add(mesh);
  return own(mesh);
}

/** Nenúfares con flores que flotan y giran suavemente sobre la laguna. */
function createLilyPads(THREE: Three, root: ThreeNs.Object3D, own: Own): Step {
  const padGeo = own(new THREE.CircleGeometry(1, 14, 0.35, TAU - 0.7));
  const pads = instanced(THREE, root, own, padGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })), PADS, true);
  const flowerGeo = own(new THREE.SphereGeometry(0.22, 8, 6));
  const flowers = instanced(THREE, root, own, flowerGeo, own(new THREE.MeshBasicMaterial({ color: 0xffffff })), PADS, true);
  const col = new THREE.Color();
  const tint = [0x6cc86a, 0x8fe07c, 0x4fb87a];
  const bloom = [0xffc2d8, 0xffffff, 0xfff0a0];
  const spots = Array.from({ length: PADS }, (_, i) => {
    const a = rand(i + 1) * TAU;
    const r = 7 + rand(i + 2) * 22;
    pads.setColorAt(i, col.setHex(tint[i % 3]));
    flowers.setColorAt(i, col.setHex(bloom[i % 3]));
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.5 + rand(i + 3) * 0.7, ph: rand(i + 4) * TAU, bloom: rand(i + 5) > 0.45 };
  });
  const o = new THREE.Object3D();
  return (t, on) => {
    spots.forEach((p, i) => {
      o.position.set(p.x + Math.sin(t * 0.15 + p.ph) * 0.3 * on, 0.015 + Math.sin(t * 0.8 + p.ph) * 0.02 * on, p.z);
      o.rotation.set(-Math.PI / 2 + Math.sin(t * 0.6 + p.ph) * 0.03 * on, 0, p.ph + t * 0.05);
      o.scale.setScalar(p.s);
      o.updateMatrix();
      pads.setMatrixAt(i, o.matrix);
      o.position.y += 0.1 * p.s;
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(p.bloom ? p.s : 0);
      o.updateMatrix();
      flowers.setMatrixAt(i, o.matrix);
    });
    pads.instanceMatrix.needsUpdate = true;
    flowers.instanceMatrix.needsUpdate = true;
  };
}

/** Ondas concéntricas que nacen y se desvanecen; se tiñen de rojo en fallo. */
function createRipples(THREE: Three, root: ThreeNs.Object3D, own: Own, isError: () => boolean): Step {
  const geo = own(new THREE.RingGeometry(0.92, 1, 40));
  const mat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const mesh = instanced(THREE, root, own, geo, mat, RIPPLES, true);
  const col = new THREE.Color();
  const o = new THREE.Object3D();
  const src = Array.from({ length: RIPPLES }, (_, i) => ({ x: (rand(i + 61) - 0.5) * 44, z: (rand(i + 62) - 0.5) * 44, period: 5 + rand(i + 63) * 4, ph: rand(i + 64) * 10 }));
  return (t, on) => {
    const err = isError();
    src.forEach((s, i) => {
      const u = ((t + s.ph) % s.period) / s.period;
      o.position.set(s.x, 0.03, s.z);
      o.rotation.set(-Math.PI / 2, 0, 0);
      o.scale.setScalar(on === 0 ? 0 : 0.3 + u * 3.4);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      const f = (1 - u) * (1 - u) * 0.5;
      mesh.setColorAt(i, err ? col.setRGB(f, f * 0.3, f * 0.4) : col.setRGB(f * 0.8, f, f));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
}

/** Burbujas translúcidas que suben con vaivén y orbes de cristal con brillo que flotan. */
function createBubbles(THREE: Three, root: ThreeNs.Object3D, own: Own): Step {
  const sphere = own(new THREE.SphereGeometry(1, 12, 10));
  const bubbleMat = own(new THREE.MeshBasicMaterial({ color: 0xcdf4ff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
  const bubbles = instanced(THREE, root, own, sphere, bubbleMat, BUBBLES);
  const orbMat = own(new THREE.MeshPhongMaterial({ color: 0xbdeeff, transparent: true, opacity: 0.22, shininess: 120, specular: 0xffffff, depthWrite: false }));
  const orbs = instanced(THREE, root, own, sphere, orbMat, ORBS);
  const glints = instanced(THREE, root, own, sphere, own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 })), ORBS);
  const o = new THREE.Object3D();
  const bs = Array.from({ length: BUBBLES }, (_, i) => ({ x: (rand(i + 71) - 0.5) * 40, z: (rand(i + 72) - 0.5) * 40, v: 0.5 + rand(i + 73) * 0.9, s: 0.06 + rand(i + 74) * 0.16, ph: rand(i + 75) * 20 }));
  const os = Array.from({ length: ORBS }, (_, i) => ({ x: (rand(i + 81) - 0.5) * 34, y: 2 + rand(i + 82) * 5, z: (rand(i + 83) - 0.5) * 30, r: 0.5 + rand(i + 84) * 0.7, ph: rand(i + 85) * TAU }));
  return (t, on) => {
    bs.forEach((b, i) => {
      const y = (t * b.v + b.ph) % 9;
      o.position.set(b.x + Math.sin(t * 0.9 + b.ph) * 0.35 * on, y, b.z + Math.cos(t * 0.7 + b.ph) * 0.3 * on);
      o.scale.setScalar(b.s * (1 - y / 12));
      o.updateMatrix();
      bubbles.setMatrixAt(i, o.matrix);
    });
    bubbles.instanceMatrix.needsUpdate = true;
    os.forEach((b, i) => {
      o.position.set(b.x + Math.sin(t * 0.2 + b.ph) * 1.2 * on, b.y + Math.sin(t * 0.45 + b.ph) * 0.5 * on, b.z + Math.cos(t * 0.17 + b.ph) * 1.2 * on);
      o.scale.setScalar(b.r);
      o.updateMatrix();
      orbs.setMatrixAt(i, o.matrix);
      o.position.x -= b.r * 0.35;
      o.position.y += b.r * 0.4;
      o.scale.setScalar(b.r * 0.14);
      o.updateMatrix();
      glints.setMatrixAt(i, o.matrix);
    });
    orbs.instanceMatrix.needsUpdate = true;
    glints.instanceMatrix.needsUpdate = true;
  };
}

/** Destellos del sol sobre el agua que parpadean punto a punto. */
function createSparkles(THREE: Three, root: ThreeNs.Object3D, own: Own): Step {
  const pos = new Float32Array(SPARKLES * 3);
  const colors = new Float32Array(SPARKLES * 3);
  const ph = new Float32Array(SPARKLES);
  for (let i = 0; i < SPARKLES; i += 1) {
    pos.set([(rand(i + 91) - 0.5) * 56, 0.05, (rand(i + 92) - 0.5) * 56], i * 3);
    ph[i] = rand(i + 93) * TAU;
  }
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const colAttr = new THREE.BufferAttribute(colors, 3);
  geo.setAttribute('color', colAttr);
  const mat = own(new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  root.add(points);
  return (t) => {
    for (let i = 0; i < SPARKLES; i += 1) {
      const v = Math.max(0, Math.sin(t * (1.6 + (i % 5) * 0.4) + ph[i]));
      const g = v * v * v;
      colors[i * 3] = g;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = g * 0.9;
    }
    colAttr.needsUpdate = true;
  };
}

/** Mariposas y gaviotas: planos instanciados que baten alas siguiendo trayectorias de Lissajous. */
function createFlyers(THREE: Three, root: ThreeNs.Object3D, own: Own): Step {
  const geo = own(new THREE.PlaneGeometry(1, 0.5));
  const mesh = instanced(THREE, root, own, geo, own(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })), FLYERS, true);
  const col = new THREE.Color();
  const wings = [0xffb347, 0xff8fb8, 0xfff3a0, 0xb8a4ff];
  const fl = Array.from({ length: FLYERS }, (_, i) => {
    const gull = i >= GULLS_FROM;
    mesh.setColorAt(i, col.setHex(gull ? 0xffffff : wings[i % wings.length]));
    return {
      gull,
      cx: (rand(i + 101) - 0.5) * 20,
      cz: (rand(i + 102) - 0.5) * 20,
      rx: gull ? 14 + rand(i + 103) * 8 : 3 + rand(i + 103) * 5,
      rz: gull ? 10 + rand(i + 104) * 6 : 2 + rand(i + 104) * 4,
      h: gull ? 11 + rand(i + 105) * 4 : 1.2 + rand(i + 105) * 2,
      sp: (gull ? 0.07 : 0.22) + rand(i + 106) * 0.1,
      ph: rand(i + 107) * TAU,
      size: gull ? 1.1 : 0.32,
    };
  });
  const o = new THREE.Object3D();
  return (t, on) => {
    fl.forEach((f, i) => {
      const a = t * f.sp + f.ph;
      o.position.set(f.cx + Math.cos(a) * f.rx, f.h + Math.sin(a * 2.3) * (f.gull ? 0.6 : 0.4), f.cz + Math.sin(a * 1.3) * f.rz);
      o.rotation.set(-Math.PI / 2, 0, -a + Math.PI);
      const flap = on === 0 ? 1 : 0.25 + Math.abs(Math.sin(t * (f.gull ? 2.6 : 9) + f.ph)) * 0.9;
      o.scale.set(f.size, f.size * flap, 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

/** Islas flotantes lejanas con palmera y vaivén lento. */
function createIslands(THREE: Three, root: ThreeNs.Object3D, own: Own): Step {
  const rock = own(new THREE.ConeGeometry(1, 1.6, 8));
  const top = own(new THREE.CylinderGeometry(1, 1, 0.14, 10));
  const trunk = own(new THREE.CylinderGeometry(0.05, 0.09, 1, 5));
  const crown = own(new THREE.SphereGeometry(0.45, 8, 6));
  const rockMat = own(new THREE.MeshLambertMaterial({ color: 0xa9dcf5 }));
  const grassMat = own(new THREE.MeshLambertMaterial({ color: 0x78d06a }));
  const trunkMat = own(new THREE.MeshLambertMaterial({ color: 0xc9a77a }));
  const isles = Array.from({ length: ISLANDS }, (_, i) => {
    const g = new THREE.Group();
    const r = 0.9 + rand(i + 111) * 1.1;
    const body = new THREE.Mesh(rock, rockMat);
    body.rotation.x = Math.PI;
    body.position.y = -0.8 * r;
    body.scale.set(r, r, r);
    const lawn = new THREE.Mesh(top, grassMat);
    lawn.scale.set(r, 1, r);
    const stem = new THREE.Mesh(trunk, trunkMat);
    stem.scale.y = 1.4 + r * 0.5;
    stem.position.set(0.2 * r, 0.7 + r * 0.25, 0);
    const leaves = new THREE.Mesh(crown, grassMat);
    leaves.position.set(0.2 * r, 1.4 + r * 0.5, 0);
    leaves.scale.set(1.6, 0.6, 1.6);
    g.add(body, lawn, stem, leaves);
    const a = (i / ISLANDS) * TAU + rand(i + 112);
    const dist = 30 + rand(i + 113) * 14;
    const base = { x: Math.cos(a) * dist, y: 5 + rand(i + 114) * 7, z: Math.sin(a) * dist };
    g.position.set(base.x, base.y, base.z);
    root.add(g);
    return { g, base, ph: rand(i + 115) * TAU };
  });
  return (t, on) => {
    isles.forEach((s) => {
      s.g.position.y = s.base.y + Math.sin(t * 0.3 + s.ph) * 0.45 * on;
      s.g.rotation.y = t * 0.03 + s.ph;
    });
  };
}

/** Arco iris tenue de bandas concéntricas detrás del horizonte. */
function createRainbow(THREE: Three, root: ThreeNs.Object3D, own: Own): Step {
  const bands = [0xff6b8a, 0xffb347, 0xfff3a0, 0x78d06a, 0x4fc3f0, 0x8a7cf0].map((c, i) => {
    const geo = own(new THREE.TorusGeometry(46 - i * 1.1, 0.55, 6, 64, Math.PI));
    const mat = own(new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(-8, -3, -52);
    m.renderOrder = -9;
    root.add(m);
    return mat;
  });
  return (t, on) => {
    const v = 0.14 + 0.04 * Math.sin(t * 0.3) * on;
    bands.forEach((m) => { m.opacity = v; });
  };
}

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createAeroFx(args: WorldFxArgs): WorldFx {
  const { THREE, parent, own } = args;
  const root = new THREE.Group();
  parent.add(root);
  let error = false;
  const steps: Step[] = [
    createLilyPads(THREE, root, own),
    createRipples(THREE, root, own, () => error),
    createBubbles(THREE, root, own),
    createSparkles(THREE, root, own),
    createFlyers(THREE, root, own),
    createIslands(THREE, root, own),
    createRainbow(THREE, root, own),
  ];
  let clock = 0;
  steps.forEach((s) => s(0, 0));
  return {
    frame(dt, _t, ctx) {
      error = ctx.error;
      clock += dt * pace(ctx.busy, ctx.error, ctx.calm);
      const on = ctx.calm ? 0 : 1;
      for (let i = 0; i < steps.length; i += 1) steps[i](clock, on);
    },
  };
}

/**
 * Viste la torre de una sesión (anima sus piezas y añade extras al grupo); `null` deja la torre como la monta `world-build`.
 *
 * @param _args grupo de la torre, materiales y paleta.
 */
export function createAeroTowerSkin(_args: TowerSkinArgs): TowerSkin | null {
  return null;
}

/**
 * Dibuja los cables del trazado a la manera de la piel; `null` conserva las líneas por defecto de `world-build`.
 *
 * @param _args grupo del árbol y caminos [x, z].
 */
export function createAeroWires(_args: WiresArgs): WiresFx | null {
  return null;
}
