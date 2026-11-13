/**
 * Formas Frutiger Aero: orbes de cristal, burbujas, nubes, fuente y estanques.
 * Sin PBR real: Phong + transparencia fingen el gloss de Vista/Aqua.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

export interface AeroGeos {
  sphere: ThreeNs.BufferGeometry;
  bubble: ThreeNs.BufferGeometry;
  disc: ThreeNs.BufferGeometry;
  torus: ThreeNs.BufferGeometry;
  /** Caja unidad: carcasa, bisel y pantalla del monitor. */
  box: ThreeNs.BufferGeometry;
  /** Tronco de pirámide que estrecha la parte trasera del monitor (el "culo" del CRT). */
  taper: ThreeNs.BufferGeometry;
  /** Tubo de rayos catódicos que se ve a través del cristal. */
  tube: ThreeNs.BufferGeometry;
  /** Plano unidad: capa de líneas de barrido sobre la pantalla. */
  plane: ThreeNs.BufferGeometry;
  /** Paralelogramo estrecho: reflejo diagonal del cristal de la pantalla. */
  gloss: ThreeNs.BufferGeometry;
  /** Botón/perilla del bisel. */
  knob: ThreeNs.BufferGeometry;
  /** Textura de líneas de barrido (1×4 px que se repite en vertical). */
  scan: ThreeNs.DataTexture;
}

/** Materiales del monitor que se crean por torre (viven con el árbol, no con la escena). */
export interface AeroMonitorMats {
  /** Cristal oscuro tras la pantalla. */
  bezel: ThreeNs.Material;
  /** Plástico oscuro del tubo y las rejillas de ventilación. */
  dark: ThreeNs.Material;
  /** Cristal de la carcasa (se reutiliza para el culo). */
  shell: ThreeNs.Material;
  /** Perillas y botón de encendido. */
  knob: ThreeNs.Material;
  /** Líneas de barrido sobre la pantalla (usa `geos.scan`). */
  scan: ThreeNs.Material;
  /** Reflejo diagonal aditivo. */
  gloss: ThreeNs.Material;
}

/** Textura 1×4 con una línea oscura de cada cuatro: se repite en vertical para simular el barrido del tubo. */
function createScanTexture(THREE: Three): ThreeNs.DataTexture {
  const data = new Uint8Array([0, 20, 40, 150, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 4, THREE.RGBAFormat);
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 16);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Paralelogramo del reflejo (en coordenadas de la pantalla unidad, siempre dentro de ±0.5). */
function createGlossShape(THREE: Three): ThreeNs.ShapeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.42, -0.46);
  shape.lineTo(-0.27, -0.46);
  shape.lineTo(0.1, 0.46);
  shape.lineTo(-0.05, 0.46);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/** Geometrías compartidas del paisaje Aero. */
export function createAeroGeos(THREE: Three, own: <T extends { dispose(): void }>(o: T) => T): AeroGeos {
  return {
    plane: own(new THREE.PlaneGeometry(1, 1)),
    gloss: own(createGlossShape(THREE)),
    knob: own(new THREE.CylinderGeometry(0.5, 0.5, 1, 14)),
    scan: own(createScanTexture(THREE)),
    sphere: own(new THREE.SphereGeometry(0.5, 20, 16)),
    bubble: own(new THREE.SphereGeometry(0.5, 14, 12)),
    disc: own(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 24)),
    torus: own(new THREE.TorusGeometry(0.42, 0.05, 10, 24)),
    box: own(new THREE.BoxGeometry(1, 1, 1)),
    taper: own(new THREE.CylinderGeometry(0.34, 0.7, 1, 4, 1, false, Math.PI / 4)),
    tube: own(new THREE.CylinderGeometry(0.16, 0.34, 1, 14)),
  };
}

/**
 * Detalles del monitor: bisel oscuro, culo troncopiramidal, tubo interior visible por transparencia,
 * rejillas de ventilación, perillas con botón de encendido, líneas de barrido y reflejo en la pantalla.
 * Los hijos de la carcasa viven en su espacio local (caja unidad) y escalan con ella; los de la pantalla, en el suyo.
 *
 * @param body carcasa a la que se anclan bisel, culo, tubo, rejillas y perillas.
 * @param screen placa de pantalla a la que se anclan barrido y reflejo.
 * @param mats materiales por torre.
 */
export function decorateAeroMonitor(
  THREE: Three,
  geos: AeroGeos,
  body: ThreeNs.Mesh,
  screen: ThreeNs.Mesh,
  mats: AeroMonitorMats,
): void {
  const bezel = new THREE.Mesh(geos.box, mats.bezel);
  bezel.scale.set(0.86, 0.78, 0.02);
  bezel.position.set(0, 0.06, 0.5);
  const rear = new THREE.Mesh(geos.taper, mats.shell);
  rear.rotation.x = -Math.PI / 2;
  rear.scale.set(1.15, 0.9, 0.9);
  rear.position.set(0, 0, -0.9);
  const tube = new THREE.Mesh(geos.tube, mats.dark);
  tube.rotation.x = -Math.PI / 2;
  tube.scale.set(1, 1.1, 1);
  tube.position.set(0, 0.04, -0.12);
  body.add(bezel, rear, tube);

  // Rejillas de ventilación sobre la carcasa.
  for (let i = 0; i < 6; i += 1) {
    const slot = new THREE.Mesh(geos.box, mats.dark);
    slot.scale.set(0.6, 0.012, 0.03);
    slot.position.set(0, 0.502, -0.38 + i * 0.1);
    body.add(slot);
  }

  // Franja de controles bajo la pantalla: dos perillas y el botón de encendido.
  for (const [x, r] of [[-0.36, 0.045], [-0.24, 0.045], [0.36, 0.06]] as const) {
    const knob = new THREE.Mesh(geos.knob, mats.knob);
    knob.rotation.x = Math.PI / 2;
    knob.scale.set(r, 0.03, r);
    knob.position.set(x, -0.38, 0.51);
    body.add(knob);
  }

  // Cristal de la pantalla: barrido del tubo y reflejo diagonal.
  const scan = new THREE.Mesh(geos.plane, mats.scan);
  scan.position.z = 0.6;
  const gloss = new THREE.Mesh(geos.gloss, mats.gloss);
  gloss.position.z = 0.7;
  screen.add(scan, gloss);
}

/**
 * Torre = monitor CRT traslúcido: pie de cristal, carcasa, pantalla que muestra el estado y LED.
 *
 * @param segs [pie, carcasa, pantalla].
 * @param cap LED de encendido.
 * @param h altura lógica de la torre; define el tamaño del monitor.
 * @param off offsets por segmento [x,y,z,rotZ] (fallo).
 */
export function layoutAeroMonitor(
  segs: ThreeNs.Mesh[],
  cap: ThreeNs.Mesh,
  outline: ThreeNs.Object3D,
  h: number,
  off: number[][],
): void {
  const o0 = off[0] ?? [0, 0, 0, 0];
  const o1 = off[1] ?? [0, 0, 0, 0];
  const o2 = off[2] ?? [0, 0, 0, 0];
  const s = Math.min(1.05, Math.max(0.8, h * 0.5));
  const baseY = 0.04;
  const footH = 0.12 * s;
  const bodyH = s * 0.95;
  const bodyD = s * 0.95;
  const bodyY = baseY + footH + bodyH / 2;

  // Pie: disco de cristal bajo la carcasa.
  segs[0].scale.set(s * 0.9, 1, s * 0.8);
  segs[0].position.set(o0[0], baseY + o0[1], o0[2]);
  segs[0].rotation.set(0, 0, o0[3]);

  // Carcasa traslúcida (el culo se ancla como hijo y escala con ella).
  segs[1].scale.set(s * 1.15, bodyH, bodyD);
  segs[1].position.set(o1[0], bodyY + o1[1], o1[2]);
  segs[1].rotation.z = o1[3];

  // Pantalla: placa frontal que luce el color de estado.
  segs[2].scale.set(s * 0.9, bodyH * 0.72, 0.02);
  segs[2].position.set(o2[0], bodyY + bodyH * 0.06 + o2[1], bodyD / 2 + 0.015 + o2[2]);
  segs[2].rotation.z = o2[3];

  // LED bajo la pantalla.
  cap.scale.setScalar(0.07 * s + 0.03);
  cap.position.set(s * 0.42 + o2[0] * 0.3, bodyY - bodyH * 0.4 + o2[1], bodyD / 2 + 0.03);
  cap.rotation.z = o2[3] * 0.3;

  outline.visible = false;
  outline.scale.set(s * 1.2, bodyH, bodyD);
  outline.position.set(0, bodyY, 0);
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

/** Nubes blandas al fondo (el sol y el degradado los pinta la cúpula de `world-sky.ts`). */
export function buildAeroSky(
  THREE: Three,
  parent: ThreeNs.Object3D,
  sphere: ThreeNs.BufferGeometry,
  cloudMat: ThreeNs.Material,
): ThreeNs.Mesh[] {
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
