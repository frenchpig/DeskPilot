/**
 * Cables del Mundo Golpe: cinta de escenario negra con filos rojos y flechas oblicuas que avanzan hacia las torres,
 * clavijas octogonales en cada vértice y tarjetas de aviso que viajan por la cinta (de la raíz a las sesiones).
 * Con trabajo corren más y más seguidas; en fallo se detienen, tiemblan y se ponen rojas; en reposo no hay flujo.
 */
import { ribbonGeometry } from '../unix/world-fsn.ts';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { cumulative, rand, sampleAlong, type PathSample } from './world-logic.ts';
import { cardTexture, tapeTexture } from './world-tex.ts';

/** Tope de tarjetas en todo el trazado. */
const MAX_CARDS = 120;
/** Distancia media entre tarjetas de un mismo camino. */
const CARD_GAP = 1.5;
/** Altura de las tarjetas sobre el suelo. */
const CARD_Y = 0.1;

interface Card {
  path: number;
  phase: number;
  speed: number;
}

/**
 * Crea los cables de la piel Golpe.
 *
 * @param args grupo del árbol, paleta y caminos [x, z].
 * @returns animador de los cables, o `null` si no hay caminos.
 */
export function createGolpeWires(args: WiresArgs): WiresFx | null {
  const { THREE, own, group, paths } = args;
  if (paths.length === 0) return null;

  const tape = ribbonGeometry(paths, 0.17, 0.03, 0.8);
  const tapeGeo = own(new THREE.BufferGeometry());
  tapeGeo.setAttribute('position', new THREE.Float32BufferAttribute(tape.positions, 3));
  tapeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tape.uvs, 2));
  tapeGeo.setIndex(tape.indices);
  const tapeTex = own(tapeTexture(THREE));
  const tapeMat = own(new THREE.MeshBasicMaterial({ map: tapeTex, side: THREE.DoubleSide }));
  group.add(new THREE.Mesh(tapeGeo, tapeMat));

  const nodes: [number, number][] = [];
  const seen = new Set<string>();
  for (const pts of paths) {
    for (const [x, z] of pts) {
      const key = `${Math.round(x * 50)},${Math.round(z * 50)}`;
      if (!seen.has(key)) {
        seen.add(key);
        nodes.push([x, z]);
      }
    }
  }
  const ringMat = own(new THREE.MeshBasicMaterial({ color: 0xf9f8f5 }));
  const capMat = own(new THREE.MeshBasicMaterial({ color: 0xdd0011 }));
  const ring = new THREE.InstancedMesh(own(new THREE.CylinderGeometry(0.15, 0.17, 0.04, 8)), ringMat, nodes.length);
  const capNodes = new THREE.InstancedMesh(own(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 8)), capMat, nodes.length);
  const m4 = new THREE.Matrix4();
  nodes.forEach(([x, z], i) => {
    ring.setMatrixAt(i, m4.makeTranslation(x, 0.045, z));
    capNodes.setMatrixAt(i, m4.makeTranslation(x, 0.07, z));
  });
  ring.frustumCulled = false;
  capNodes.frustumCulled = false;
  group.add(ring, capNodes);

  const cums = paths.map((p) => cumulative(p));
  const cards: Card[] = [];
  paths.forEach((_, pi) => {
    const n = Math.min(6, Math.max(1, Math.round(cums[pi][cums[pi].length - 1] / CARD_GAP)));
    for (let k = 0; k < n && cards.length < MAX_CARDS; k += 1) {
      cards.push({ path: pi, phase: (k + rand(pi * 7 + k)) / n, speed: 0.85 + rand(pi + k * 3) * 0.3 });
    }
  });
  const cardMesh = new THREE.InstancedMesh(
    own(new THREE.BoxGeometry(0.2, 0.012, 0.13)),
    own(new THREE.MeshBasicMaterial({ map: own(cardTexture(THREE)) })),
    cards.length,
  );
  cardMesh.frustumCulled = false;
  group.add(cardMesh);

  const sample: PathSample = { x: 0, z: 0, dx: 1, dz: 0 };
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const yaw = new THREE.Quaternion();
  const roll = new THREE.Quaternion();
  const axisY = new THREE.Vector3(0, 1, 0);
  const axisX = new THREE.Vector3(1, 0, 0);
  const tint = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const alarm = new THREE.Color(0xff3a48);
  let flow = 0;
  let last = -1;
  let lastError: boolean | null = null;

  return {
    frame(t, error, busy, calm) {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      const drive = calm ? 0 : error ? 0.04 : 0.35 + Math.min(1, busy / 3) * 0.9;
      flow += dt * drive;
      tapeTex.offset.x = -(flow * 0.5) % 1;
      tapeMat.color.copy(error && !calm && Math.floor(t * 6) % 2 ? tint.setHex(0xff8080) : white);
      capMat.color.setHex(error && !calm && Math.floor(t * 8) % 2 ? 0xf9f8f5 : 0xdd0011);

      cards.forEach((c, i) => {
        const cum = cums[c.path];
        const total = cum[cum.length - 1];
        const s = ((c.phase * total + flow * c.speed * 0.55 * total) % total + total) % total;
        sampleAlong(paths[c.path], cum, s, sample);
        const wobble = error && !calm ? (rand(Math.floor(t * 18) + i) - 0.5) * 0.06 : 0;
        const flutter = calm ? 0 : Math.sin(t * 3 + i * 1.7) * 0.18;
        pos.set(sample.x - sample.dz * wobble, CARD_Y + (calm ? 0 : Math.sin(t * 2.6 + i) * 0.015), sample.z + sample.dx * wobble);
        yaw.setFromAxisAngle(axisY, -Math.atan2(sample.dz, sample.dx));
        roll.setFromAxisAngle(axisX, flutter);
        cardMesh.setMatrixAt(i, m4.compose(pos, yaw.multiply(roll), scl));
      });
      cardMesh.instanceMatrix.needsUpdate = true;

      if (error !== lastError) {
        lastError = error;
        cards.forEach((_, i) => cardMesh.setColorAt(i, error ? alarm : white));
        if (cardMesh.instanceColor) cardMesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
