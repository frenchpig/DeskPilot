/**
 * Formas Frutiger Aero: orbes de cristal, burbujas, colinas, fuente y estanques.
 * Sin PBR real: Phong + transparencia fingen el gloss de Vista/Aqua.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export interface AeroGeos {
  sphere: ThreeNs.BufferGeometry;
  bubble: ThreeNs.BufferGeometry;
  disc: ThreeNs.BufferGeometry;
  torus: ThreeNs.BufferGeometry;
  hill: ThreeNs.BufferGeometry;
}

/** Geometrías compartidas del paisaje Aero. */
export function createAeroGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): AeroGeos {
  return {
    sphere: own(new THREE.SphereGeometry(0.5, 20, 16)),
    bubble: own(new THREE.SphereGeometry(0.5, 14, 12)),
    disc: own(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 24)),
    torus: own(new THREE.TorusGeometry(0.42, 0.05, 10, 24)),
    hill: own(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
  };
}

/**
 * Torre = gota / orbe apilado: base lisa, cuerpo de cristal, anillo de agua, highlight.
 */
export function layoutAeroOrb(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const bodyR = Math.max(0.35, h * 0.38);
  const baseY = 0.04;

  // Lily pad / pedestal
  segs[0].scale.set(1.1, 1, 1.1);
  segs[0].position.set(o0[0], baseY + o0[1], o0[2]);
  segs[0].rotation.set(0, 0, o0[3]);

  // Orbe principal de cristal
  segs[1].scale.setScalar(bodyR * 2);
  segs[1].position.set(o1[0], baseY + bodyR + 0.05 + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  // Anillo / torus de agua alrededor
  segs[2].scale.setScalar(bodyR * 1.35);
  segs[2].position.set(o2[0], baseY + bodyR * 0.85 + o2[1], o2[2]);
  segs[2].rotation.set(Math.PI / 2 + o2[3] * 0.2, 0, o2[3]);

  // Highlight / burbuja superior
  const capR = bodyR * 0.35;
  cap.scale.setScalar(capR * 2);
  cap.position.set(bodyR * 0.25 + o2[0] * 0.2, baseY + bodyR * 1.55 + o2[1], -bodyR * 0.15);
  cap.rotation.z = o2[3] * 0.3;

  outline.visible = false;
  outline.scale.setScalar(bodyR * 2.2);
  outline.position.set(0, baseY + bodyR, 0);
}

/** Colinas verdes al fondo (media esfera). */
export function buildAeroHills(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geo: ThreeNs.BufferGeometry,
  mat: ThreeNs.Material,
): void {
  const spots: [number, number, number][] = [
    [-14, -8, 7],
    [16, -6, 9],
    [-6, 12, 5.5],
    [10, 14, 6.5],
    [0, -14, 8],
  ];
  for (const [x, z, s] of spots) {
    const hill = new THREE.Mesh(geo, mat);
    hill.scale.set(s, s * 0.75, s);
    hill.position.set(x, -0.02, z);
    parent.add(hill);
  }
}

/** Cúpula / fuente en la raíz. */
export function buildAeroFountain(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: AeroGeos,
  glassMat: ThreeNs.Material,
  waterMat: ThreeNs.Material,
  padMat: ThreeNs.Material,
  x: number,
  z: number,
): void {
  const pad = new THREE.Mesh(geos.disc, padMat);
  pad.scale.set(2.4, 1, 2.4);
  pad.position.set(x, 0.05, z);
  parent.add(pad);

  const pool = new THREE.Mesh(geos.disc, waterMat);
  pool.scale.set(1.8, 1, 1.8);
  pool.position.set(x, 0.09, z);
  parent.add(pool);

  const dome = new THREE.Mesh(geos.sphere, glassMat);
  dome.scale.set(1.5, 1.2, 1.5);
  dome.position.set(x, 0.85, z);
  parent.add(dome);

  for (let i = 0; i < 3; i += 1) {
    const ring = new THREE.Mesh(geos.torus, waterMat);
    ring.scale.setScalar(0.7 + i * 0.25);
    ring.position.set(x, 0.2 + i * 0.12, z);
    ring.rotation.x = Math.PI / 2;
    parent.add(ring);
  }
}

/** Estanque circular de proyecto. */
export function buildAeroPool(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geos: AeroGeos,
  waterMat: ThreeNs.Material,
  rimMat: ThreeNs.Material,
  x: number,
  z: number,
  w: number,
): void {
  const r = Math.max(0.7, w * 0.28);
  const rim = new THREE.Mesh(geos.disc, rimMat);
  rim.scale.set(r * 2.1, 1, r * 2.1);
  rim.position.set(x, 0.06, z);
  parent.add(rim);
  const water = new THREE.Mesh(geos.disc, waterMat);
  water.scale.set(r * 1.85, 1, r * 1.85);
  water.position.set(x, 0.1, z);
  parent.add(water);
}

/** Spawnea burbujas ambient libres. */
export function spawnAeroBubbles(
  THREE: Three,
  parent: ThreeNs.Object3D,
  geo: ThreeNs.BufferGeometry,
  mat: ThreeNs.Material,
  count: number,
): { mesh: ThreeNs.Mesh; phase: number; speed: number; radius: number }[] {
  const out: { mesh: ThreeNs.Mesh; phase: number; speed: number; radius: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const mesh = new THREE.Mesh(geo, mat);
    const radius = 0.08 + (i % 5) * 0.04;
    mesh.scale.setScalar(radius * 2);
    mesh.position.set((i % 7) * 2.1 - 6, 0.4 + (i % 4) * 0.5, (i % 5) * 2.4 - 5);
    parent.add(mesh);
    out.push({ mesh, phase: i * 1.3, speed: 0.25 + (i % 4) * 0.08, radius });
  }
  return out;
}

/** Sol + nubes blandas al fondo (siluetas billboard-ish). */
export function buildAeroSky(
  THREE: Three,
  parent: ThreeNs.Object3D,
  disc: ThreeNs.BufferGeometry,
  sphere: ThreeNs.BufferGeometry,
  sunMat: ThreeNs.Material,
  cloudMat: ThreeNs.Material,
): ThreeNs.Mesh[] {
  const sun = new THREE.Mesh(disc, sunMat);
  sun.scale.set(3.2, 0.08, 3.2);
  sun.position.set(10, 9.5, -14);
  sun.rotation.x = -0.55;
  parent.add(sun);

  const clouds: ThreeNs.Mesh[] = [];
  const spots: [number, number, number, number][] = [
    [-8, 7.5, -12, 2.8],
    [-2, 8.2, -13, 3.4],
    [4, 7.8, -11, 2.4],
    [12, 8.6, -10, 3.0],
    [-12, 6.8, -9, 2.0],
  ];
  for (const [x, y, z, s] of spots) {
    const c = new THREE.Mesh(sphere, cloudMat);
    c.scale.set(s, s * 0.45, s * 0.7);
    c.position.set(x, y, z);
    parent.add(c);
    clouds.push(c);
  }
  return clouds;
}

/** Flores / lilies alrededor de un estanque. */
export function buildAeroFlora(
  THREE: Three,
  parent: ThreeNs.Object3D,
  disc: ThreeNs.BufferGeometry,
  padMat: ThreeNs.Material,
  bloomMat: ThreeNs.Material,
  x: number,
  z: number,
  r: number,
): void {
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    const pad = new THREE.Mesh(disc, padMat);
    pad.scale.set(0.28, 1, 0.28);
    pad.position.set(px, 0.05, pz);
    parent.add(pad);
    const bloom = new THREE.Mesh(disc, bloomMat);
    bloom.scale.set(0.12, 1, 0.12);
    bloom.position.set(px, 0.09, pz);
    parent.add(bloom);
  }
}

/**
 * Cables Aero: arcos de agua (seno en Y) en vez de líneas al ras del suelo.
 * @returns pares de vértices intercalados para LineSegments.
 */
export function aeroWireSegs(pts: readonly [number, number][], lift = 0.55): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const steps = 8;
    for (let s = 0; s < steps; s += 1) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      out.push(
        x0 + (x1 - x0) * t0, Math.sin(t0 * Math.PI) * lift, z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1, Math.sin(t1 * Math.PI) * lift, z0 + (z1 - z0) * t1,
      );
    }
  }
  return out;
}
