/**
 * Cables de audio del Mundo Llama: dos cintas paralelas (canal izquierdo verde y derecho ámbar) con clavijas RCA en
 * los extremos y notas luminosas que fluyen por ellas. Todo instanciado; los paquetes aceleran con el trabajo, se
 * frenan en rojo con el fallo y quedan quietos con `calm`.
 */
import type * as ThreeNs from 'three';
import type { WiresArgs, WiresFx } from '../unix/world-fx.ts';
import { AMBER, LCD_GREEN, WARN, llamaKit, rand } from './world-tex.ts';

const GAP = 0.055;
const RIBBON_Y = 0.045;
const PACKET_SPACING = 1.15;
const MAX_PACKETS = 900;

/** Cinta de un canal: extremos, longitud y ángulo. */
interface Ribbon {
  x0: number;
  z0: number;
  len: number;
  ux: number;
  uz: number;
  ang: number;
  ch: number;
}

/**
 * Crea los cables animados del trazado.
 *
 * @param a grupo del árbol y caminos [x, z].
 * @returns animador por fotograma, o `null` si no hay trazado.
 */
export function createLlamaCables({ THREE, own, group, paths }: WiresArgs): WiresFx | null {
  const kit = llamaKit(THREE);
  const ribbons: Ribbon[] = [];
  const jacks: [number, number][] = [];
  for (const path of paths) {
    for (let i = 0; i < path.length - 1; i += 1) {
      const [xa, za] = path[i];
      const [xb, zb] = path[i + 1];
      const len = Math.hypot(xb - xa, zb - za);
      if (len < 0.05) continue;
      const ux = (xb - xa) / len;
      const uz = (zb - za) / len;
      for (const ch of [0, 1]) {
        const off = (ch === 0 ? -1 : 1) * GAP;
        ribbons.push({ x0: xa - uz * off, z0: za + ux * off, len, ux, uz, ang: -Math.atan2(uz, ux), ch });
      }
    }
    if (path.length > 1) jacks.push(path[0], path[path.length - 1]);
  }
  if (ribbons.length === 0) return null;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const instanced = (geo: ThreeNs.BufferGeometry, mat: ThreeNs.Material, n: number) => {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    group.add(mesh);
    return own(mesh);
  };
  const ribbonMesh = instanced(kit.box, own(new THREE.MeshLambertMaterial({ color: 0xffffff })), ribbons.length);
  ribbons.forEach((r, i) => {
    dummy.position.set(r.x0 + (r.ux * r.len) / 2, RIBBON_Y, r.z0 + (r.uz * r.len) / 2);
    dummy.rotation.set(0, r.ang, 0);
    dummy.scale.set(r.len, 0.035, 0.04);
    dummy.updateMatrix();
    ribbonMesh.setMatrixAt(i, dummy.matrix);
    ribbonMesh.setColorAt(i, color.setHex(r.ch === 0 ? 0x1d6b43 : 0x8a6a1c));
  });

  const jackMesh = instanced(kit.cyl, own(new THREE.MeshLambertMaterial({ color: 0xb8c2c8 })), jacks.length);
  jacks.forEach(([x, z], i) => {
    dummy.position.set(x, 0.1, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.16, 0.2, 0.16);
    dummy.updateMatrix();
    jackMesh.setMatrixAt(i, dummy.matrix);
  });

  const owner: number[] = [];
  const phase: number[] = [];
  ribbons.forEach((r, i) => {
    const n = Math.max(1, Math.floor(r.len / PACKET_SPACING));
    for (let k = 0; k < n && owner.length < MAX_PACKETS; k += 1) {
      owner.push(i);
      phase.push((k + rand(i * 7 + k)) / n);
    }
  });
  const packetMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
  const packets = instanced(kit.box, packetMat, owner.length);
  let lastError: boolean | null = null;
  let clock = 0;
  let lastT = 0;

  return {
    frame(t, error, busy, calm) {
      if (error !== lastError) {
        lastError = error;
        for (let i = 0; i < owner.length; i += 1) packets.setColorAt(i, color.setHex(error ? WARN : ribbons[owner[i]].ch === 0 ? LCD_GREEN : AMBER));
        if (packets.instanceColor) packets.instanceColor.needsUpdate = true;
      }
      const dt = calm ? 0 : Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      clock += dt * (error ? 0.15 : 0.35 + Math.min(busy, 4) * 0.55);
      for (let i = 0; i < owner.length; i += 1) {
        const r = ribbons[owner[i]];
        const s = (phase[i] + clock / Math.max(0.5, r.len / 2.2)) % 1;
        const blink = error && Math.sin(t * 18 + i * 2.1) < 0;
        dummy.position.set(r.x0 + r.ux * r.len * s, RIBBON_Y + 0.03, r.z0 + r.uz * r.len * s);
        dummy.rotation.set(0, r.ang, 0);
        dummy.scale.set(blink ? 0 : 0.18 + 0.1 * Math.sin(clock * 6 + i), 0.04, 0.05);
        dummy.updateMatrix();
        packets.setMatrixAt(i, dummy.matrix);
      }
      packets.instanceMatrix.needsUpdate = true;
    },
  };
}
