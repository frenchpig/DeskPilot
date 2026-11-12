/**
 * Tráfico del Mundo Unix: motos de luz que recorren la cuadrícula, drones con estela, satélites en órbita, pilares de datos
 * en el horizonte, cristales holográficos flotantes y un dirigible que cruza el cielo. Procedural y barato: mallas instanciadas,
 * materiales compartidos y sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { FsnCtx } from './world-fsn.ts';
import type { WorldPalette } from './world-palette.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

export interface FsnTraffic {
  frame(t: number, ctx: FsnCtx): void;
}

const BIKES = 14;
const TRAIL = 9;
const LANE = 4;
const SPAN = 64;
const DRONES = 7;
const DRONE_TRAIL = 6;
const SATS = 6;
const PILLARS = 9;
const CRYSTALS = 14;
const AIRSHIP_PERIOD = 200;

/** Pseudoaleatorio determinista en [0,1). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Crea el tráfico animado del Mundo Unix.
 *
 * @param parent grupo al que se añade el decorado.
 * @param own registra recursos para liberarlos con la escena.
 */
export function createFsnTraffic(THREE: Three, parent: ThreeNs.Object3D, own: Own, pal: WorldPalette): FsnTraffic {
  const root = new THREE.Group();
  parent.add(root);
  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const sphere = own(new THREE.SphereGeometry(1, 10, 8));
  const glowMat = (opacity: number): ThreeNs.MeshBasicMaterial =>
    own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const palette = [pal.cap.busy, 0xb06bff, 0xffb020, pal.path, 0x55e08f];

  const instanced = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, count: number): ThreeNs.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    root.add(mesh);
    own(mesh);
    return mesh;
  };

  const bikes = Array.from({ length: BIKES }, (_, i) => ({
    alongX: i % 2 === 0,
    lane: (Math.round(rand(i + 1) * 10) - 5) * LANE,
    dir: rand(i + 2) > 0.5 ? 1 : -1,
    speed: 3 + rand(i + 3) * 4,
    phase: rand(i + 4) * SPAN,
    color: palette[i % palette.length],
  }));
  const bikeMesh = instanced(box, glowMat(0.95), BIKES * TRAIL);
  bikes.forEach((b, i) => {
    for (let k = 0; k < TRAIL; k += 1) bikeMesh.setColorAt(i * TRAIL + k, col.setHex(b.color).multiplyScalar(1 - k / (TRAIL + 1)));
  });

  const drones = Array.from({ length: DRONES }, (_, i) => ({
    cx: (rand(i + 11) - 0.5) * 26,
    cz: (rand(i + 12) - 0.5) * 18,
    rx: 3 + rand(i + 13) * 6,
    rz: 2 + rand(i + 14) * 5,
    h: 2.4 + rand(i + 15) * 3.4,
    speed: (0.25 + rand(i + 16) * 0.35) * (rand(i + 17) > 0.5 ? 1 : -1),
    phase: rand(i + 18) * Math.PI * 2,
    color: palette[(i + 1) % palette.length],
  }));
  const droneBody = instanced(box, own(new THREE.MeshBasicMaterial({ color: 0x9fb4e8 })), DRONES);
  const droneGlow = instanced(sphere, glowMat(0.9), DRONES * (DRONE_TRAIL + 1));
  drones.forEach((d, i) => {
    for (let k = 0; k <= DRONE_TRAIL; k += 1) droneGlow.setColorAt(i * (DRONE_TRAIL + 1) + k, col.setHex(d.color).multiplyScalar(k === 0 ? 1 : 0.7 * (1 - k / (DRONE_TRAIL + 1))));
  });

  const satMesh = instanced(sphere, glowMat(0.95), SATS);
  const sats = Array.from({ length: SATS }, (_, i) => ({ phase: (i / SATS) * Math.PI * 2, tilt: 0.45 + rand(i + 31) * 0.5, speed: 0.04 + rand(i + 32) * 0.03, r: 62 + rand(i + 33) * 14 }));
  sats.forEach((_s, i) => satMesh.setColorAt(i, col.setHex(palette[i % palette.length])));

  const beamGeo = own(new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, true));
  const pillars = Array.from({ length: PILLARS }, (_, i) => {
    const a = rand(i + 41) * Math.PI * 2;
    const r = 34 + rand(i + 42) * 30;
    const mat = own(new THREE.MeshBasicMaterial({ color: palette[i % palette.length], transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    const mesh = new THREE.Mesh(beamGeo, mat);
    mesh.position.set(Math.cos(a) * r, 18, Math.sin(a) * r);
    mesh.scale.set(0.8 + rand(i + 43) * 1.4, 36, 0.8 + rand(i + 43) * 1.4);
    root.add(mesh);
    return { mat, phase: rand(i + 44) * 20, period: 9 + rand(i + 45) * 9 };
  });

  const octa = own(new THREE.OctahedronGeometry(1, 0));
  const crystals = Array.from({ length: CRYSTALS }, (_, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ color: palette[i % palette.length], wireframe: true, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    const mesh = new THREE.Mesh(octa, mat);
    const base = { x: (rand(i + 51) - 0.5) * 32, y: 1.8 + rand(i + 52) * 3.6, z: (rand(i + 53) - 0.5) * 22 - 2 };
    mesh.scale.setScalar(0.18 + rand(i + 54) * 0.22);
    root.add(mesh);
    return { mesh, base, spin: 0.4 + rand(i + 55), phase: rand(i + 56) * 6.28 };
  });

  const ship = new THREE.Group();
  const hull = new THREE.Mesh(sphere, own(new THREE.MeshBasicMaterial({ color: 0x0e1a46 })));
  hull.scale.set(5.5, 1.1, 1.3);
  ship.add(hull);
  const lamps = [-4, -2.4, -0.8, 0.8, 2.4, 4].map((x, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ color: i % 2 ? pal.cap.busy : 0xb06bff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    const lamp = new THREE.Mesh(sphere, mat);
    lamp.scale.setScalar(0.16);
    lamp.position.set(x, -0.95, 0);
    ship.add(lamp);
    return mat;
  });
  for (const [x, c] of [[-5.6, 0xff4d62], [5.6, 0x55e08f]] as const) {
    const nav = new THREE.Mesh(sphere, own(new THREE.MeshBasicMaterial({ color: c })));
    nav.scale.setScalar(0.22);
    nav.position.set(x, 0.1, 0);
    ship.add(nav);
  }
  root.add(ship);

  return {
    frame(t, ctx) {
      const busyBoost = 1 + Math.min(1, ctx.busy / 3) * 0.9;
      const speed = ctx.calm ? 0 : (ctx.error ? 0.1 : 1) * busyBoost;
      const flow = t * speed;
      const tone = ctx.error ? pal.moodAccent.error : -1;

      bikes.forEach((b, i) => {
        const head = (((flow * b.speed + b.phase) % SPAN) + SPAN) % SPAN - SPAN / 2;
        for (let k = 0; k < TRAIL; k += 1) {
          const along = head - b.dir * k * 0.42;
          const len = k === 0 ? 0.5 : 0.4;
          const w = 0.1 * (1 - k / (TRAIL + 2));
          scl.set(b.alongX ? len : w, 0.05, b.alongX ? w : len);
          pos.set(b.alongX ? along : b.lane, 0.07, b.alongX ? b.lane : along);
          bikeMesh.setMatrixAt(i * TRAIL + k, m4.compose(pos, quat, scl));
          if (tone >= 0) bikeMesh.setColorAt(i * TRAIL + k, col.setHex(tone).multiplyScalar(1 - k / (TRAIL + 1)));
        }
      });
      bikeMesh.instanceMatrix.needsUpdate = true;
      if (tone >= 0 && bikeMesh.instanceColor) bikeMesh.instanceColor.needsUpdate = true;

      drones.forEach((d, i) => {
        const a = d.phase + flow * d.speed;
        for (let k = 0; k <= DRONE_TRAIL; k += 1) {
          const ak = a - Math.sign(d.speed) * k * 0.09;
          pos.set(d.cx + Math.cos(ak) * d.rx, d.h + Math.sin(ak * 2) * 0.5, d.cz + Math.sin(ak) * d.rz);
          const size = k === 0 ? 0.09 : 0.07 * (1 - k / (DRONE_TRAIL + 2));
          droneGlow.setMatrixAt(i * (DRONE_TRAIL + 1) + k, m4.compose(pos, quat, scl.setScalar(size)));
          if (k === 0) droneBody.setMatrixAt(i, m4.compose(pos, quat, scl.set(0.22, 0.05, 0.22)));
        }
      });
      droneGlow.instanceMatrix.needsUpdate = true;
      droneBody.instanceMatrix.needsUpdate = true;

      sats.forEach((s, i) => {
        const a = s.phase + t * (ctx.calm ? 0 : s.speed);
        pos.set(Math.cos(a) * s.r, 46 + Math.sin(a) * s.r * s.tilt, Math.sin(a) * s.r * 0.6 - 20);
        const blink = Math.sin(t * 3 + i * 2) > 0.2 ? 1 : 0.35;
        satMesh.setMatrixAt(i, m4.compose(pos, quat, scl.setScalar(0.55 * blink)));
      });
      satMesh.instanceMatrix.needsUpdate = true;

      for (const p of pillars) {
        const cycle = ((t + p.phase) % p.period) / p.period;
        p.mat.opacity = ctx.calm ? 0.05 : 0.16 * Math.sin(cycle * Math.PI) ** 2;
      }

      for (const c of crystals) {
        c.mesh.position.set(c.base.x, c.base.y + (ctx.calm ? 0 : Math.sin(t * 0.8 + c.phase) * 0.35), c.base.z);
        if (!ctx.calm) c.mesh.rotation.set(t * c.spin * 0.5, t * c.spin, 0);
      }

      const sx = ((t * (ctx.calm ? 0 : 3.2) + 60) % AIRSHIP_PERIOD) - AIRSHIP_PERIOD / 2;
      ship.position.set(sx, 26 + Math.sin(t * 0.2), -58);
      ship.visible = Math.abs(sx) < 120;
      lamps.forEach((m, i) => {
        m.opacity = ctx.calm ? 0.8 : 0.35 + 0.65 * Math.max(0, Math.sin(t * 3 - i * 0.7));
      });
    },
  };
}
