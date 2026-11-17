/**
 * Buzón del correo neumático glass: donde baja el arco. Una bandeja flotante de cerámica con panel lila y anillo de
 * aterrizaje, bajo una campana de cristal unida al tubo por un cuello con luz de acuse. A un lado, la banderita de
 * buzón (mástil azul, bandera lima) que se alza al llegar la cápsula; encima aparece la insignia de Neo Wiwo: píldora
 * lima con la marca de visto en tinta y la sombra dura azul de sus botones. Solo construye; la animación vive en
 * `rocket.ts`.
 */
import type * as ThreeNs from 'three';
import { CERAMIC, glassMaterial, lightMaterial, type Own } from './rocket-build.ts';
import { RECV, TUBE_R } from './rocket-tube.ts';
import { G, slabGeometry } from './world-core.ts';

type Three = typeof ThreeNs;

/** Alto de la campana sobre la bandeja. */
const BELL_H = 0.37;
/** Altura de la insignia de entrega sobre la bandeja y desplazamiento lateral (fuera del tubo que baja). */
export const CHIP_Y = 0.62;
const CHIP_X = 0.66;

/** Buzón y sus piezas animables. */
export interface Receiver {
  group: ThreeNs.Group;
  flag: ThreeNs.Object3D;
  flagMat: ThreeNs.MeshLambertMaterial;
  ring: ThreeNs.MeshBasicMaterial;
  lamp: ThreeNs.MeshBasicMaterial;
  bell: ThreeNs.MeshPhongMaterial;
  chip: ThreeNs.Group;
  waves: { m: ThreeNs.Mesh; mat: ThreeNs.MeshBasicMaterial }[];
}

/**
 * Insignia de entrega: píldora lima en pie con la marca de visto en tinta y su sombra dura azul detrás.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns grupo de la insignia, oculto.
 */
function buildChip(THREE: Three, own: Own): ThreeNs.Group {
  const chip = new THREE.Group();
  chip.name = 'chip';
  const pillGeo = own(slabGeometry(THREE, 0.5, 0.2, 0.1, 0.05, 0.012));
  const pill = new THREE.Mesh(pillGeo, own(new THREE.MeshLambertMaterial({ color: G.lime, emissive: 0x1c5a00 })));
  pill.rotation.x = Math.PI / 2;
  const shadow = new THREE.Mesh(pillGeo, own(new THREE.MeshLambertMaterial({ color: G.blue })));
  shadow.rotation.x = Math.PI / 2;
  shadow.position.set(0.035, -0.035, -0.035);
  const ink = own(new THREE.MeshBasicMaterial({ color: G.ink }));
  const stroke = own(new THREE.BoxGeometry(1, 1, 1));
  for (const z of [0.028, -0.07]) {
    const short = new THREE.Mesh(stroke, ink);
    short.scale.set(0.07, 0.024, 0.008);
    short.position.set(-0.045, -0.005, z);
    short.rotation.z = -0.8;
    const long = new THREE.Mesh(stroke, ink);
    long.scale.set(0.13, 0.024, 0.008);
    long.position.set(0.025, 0.02, z);
    long.rotation.z = 0.75;
    chip.add(short, long);
  }
  chip.add(shadow, pill);
  chip.position.set(CHIP_X, RECV.y + CHIP_Y, 0);
  chip.visible = false;
  return chip;
}

/**
 * Banderita de buzón: mástil azul con bandera lima que gira de tumbada a alzada.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @returns pivote (rotación z: −π/2 tumbada, 0 alzada) y material de la bandera.
 */
function buildFlag(THREE: Three, own: Own): { flag: ThreeNs.Group; flagMat: ThreeNs.MeshLambertMaterial } {
  const flag = new THREE.Group();
  flag.position.set(0.34, RECV.y + 0.03, 0.12);
  const post = new THREE.Mesh(own(new THREE.BoxGeometry(0.026, 0.34, 0.026)), own(new THREE.MeshLambertMaterial({ color: G.blue })));
  post.position.y = 0.17;
  const flagMat = own(new THREE.MeshLambertMaterial({ color: G.lime, emissive: 0x0d2a00 }));
  const banner = new THREE.Mesh(own(new THREE.BoxGeometry(0.15, 0.1, 0.016)), flagMat);
  banner.position.set(0.085, 0.29, 0);
  const hinge = new THREE.Mesh(own(new THREE.SphereGeometry(0.028, 10, 8)), own(new THREE.MeshLambertMaterial({ color: CERAMIC })));
  flag.add(post, banner, hinge);
  flag.rotation.z = -Math.PI / 2;
  return { flag, flagMat };
}

/**
 * Construye el buzón en su sitio (el grupo vive en el espacio de la estación).
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param glowTex textura de brillo (opcional).
 * @returns buzón y piezas animables.
 */
export function buildReceiver(THREE: Three, own: Own, glowTex: ThreeNs.Texture | null): Receiver {
  const group = new THREE.Group();
  group.position.set(RECV.x, 0, RECV.z);
  const ceramic = own(new THREE.MeshLambertMaterial({ color: CERAMIC }));
  const tray = new THREE.Mesh(own(new THREE.CylinderGeometry(0.36, 0.3, 0.07, 40)), ceramic);
  tray.position.y = RECV.y - 0.035;
  const inlay = new THREE.Mesh(own(new THREE.CylinderGeometry(0.3, 0.3, 0.012, 40)), glassMaterial(THREE, own, 0xb9b9ff, 0.6));
  inlay.position.y = RECV.y + 0.002;
  const ring = lightMaterial(THREE, own, G.blue300, 0.85);
  const landing = new THREE.Mesh(own(new THREE.RingGeometry(0.16, 0.2, 48)), ring);
  landing.rotation.x = -Math.PI / 2;
  landing.position.y = RECV.y + 0.012;
  const bell = glassMaterial(THREE, own, 0xf0f0ff, 0.3);
  const dome = new THREE.Mesh(own(new THREE.SphereGeometry(0.29, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2)), bell);
  dome.position.y = RECV.y + 0.01;
  dome.scale.y = BELL_H / 0.29;
  const rim = new THREE.Mesh(own(new THREE.TorusGeometry(0.29, 0.016, 8, 48)), own(new THREE.MeshLambertMaterial({ color: G.blue })));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = RECV.y + 0.015;
  const neck = new THREE.Mesh(own(new THREE.CylinderGeometry(TUBE_R + 0.03, 0.12, 0.1, 24)), ceramic);
  neck.position.y = RECV.y + BELL_H + 0.02;
  const lamp = lightMaterial(THREE, own, G.blue300, 0.95);
  const lampRing = new THREE.Mesh(own(new THREE.TorusGeometry(TUBE_R + 0.035, 0.012, 6, 32)), lamp);
  lampRing.rotation.x = Math.PI / 2;
  lampRing.position.y = RECV.y + BELL_H + 0.05;
  group.add(tray, inlay, landing, dome, rim, neck, lampRing);
  if (glowTex) {
    const under = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), own(new THREE.MeshBasicMaterial({ map: glowTex, color: G.blue300, transparent: true, opacity: 0.5, depthWrite: false })));
    under.rotation.x = Math.PI / 2;
    under.position.y = RECV.y - 0.075;
    group.add(under);
  }
  const { flag, flagMat } = buildFlag(THREE, own);
  const chip = buildChip(THREE, own);
  const waveGeo = own(new THREE.RingGeometry(0.3, 0.335, 64));
  const waves = [G.lime, G.blue300].map((color) => {
    const mat = lightMaterial(THREE, own, color, 0);
    const m = new THREE.Mesh(waveGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = RECV.y + 0.02;
    m.visible = false;
    group.add(m);
    return { m, mat };
  });
  group.add(flag, chip);
  return { group, flag, flagMat, ring, lamp, bell, chip, waves };
}
