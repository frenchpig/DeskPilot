/**
 * Paisaje del Mundo Bitácora: anillo de pinos, tiendas lejanas con la puerta encendida, rocas, matas de hierba y
 * flores alrededor del campamento; y su vida: luciérnagas, hojas de bitácora que caen, y bruma baja que se desplaza.
 * Todo con mallas instanciadas o puntos, sin asignaciones por fotograma. Con `calm` queda quieto; al fallar las
 * luciérnagas se enrojecen y se detienen; con trabajo van más vivas.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { geoBuilder } from './world-geo.ts';
import { rand, smoothNoise } from './world-logic.ts';
import { glowTexture, mistTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

const PINES = 64;
const ROCKS = 22;
const TUFTS = 90;
const FLOWERS = 70;
const FIREFLIES = 36;
const LEAVES = 22;
const MISTS = 6;
const TENTS = 5;
const RING_MIN = 21;
const RING_MAX = 29;
const FIELD_MIN = 15;
const FALL_TOP = 6;
const TENT_COLORS = [0xc9b890, 0xb8c8d8, 0xd8a878, 0xa8c0a0, 0xd0b0c0];

/** Punto de un anillo [rMin, rMax] a partir de semillas deterministas. */
function ringPoint(i: number, rMin: number, rMax: number, seed: number): [number, number] {
  const a = rand(i * 1.37 + seed) * Math.PI * 2;
  const r = rMin + rand(i * 2.11 + seed + 5) * (rMax - rMin);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** Pino de tres pisos con tronco, en geometría fusionada de color por vértice. */
function pineGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 5);
  b.cyl(0.12, 0.18, 0.7, 0, 0.35, 0, 0x4a3226, 6);
  b.cyl(0.04, 1.0, 1.3, 0, 1.2, 0, 0x1c4a44, 8);
  b.cyl(0.03, 0.78, 1.2, 0, 2.05, 0, 0x205650, 8);
  b.cyl(0, 0.56, 1.1, 0, 2.85, 0, 0x28645a, 8);
  return b.build();
}

/** Tienda lejana: pirámide de cuatro caras con una puerta oscura. */
function tentGeometry(THREE: Three, color: number): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 9);
  const roof = new THREE.ConeGeometry(1.3, 1.5, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 0.75, 0);
  b.custom(roof, color);
  b.box(0.38, 0.5, 0.04, 0, 0.25, 0.9, 0x2a2438);
  return b.build();
}

/** Mata de hierba: tres briznas inclinadas. */
function tuftGeometry(THREE: Three): ThreeNs.BufferGeometry {
  const b = geoBuilder(THREE, 13);
  b.beam([0, 0, 0], [0.06, 0.34, 0.02], 0.03, 0.015, 0x3f7a6a);
  b.beam([0.02, 0, 0], [-0.1, 0.28, -0.04], 0.03, 0.015, 0x2f6a5c);
  b.beam([-0.02, 0, 0.02], [0.02, 0.4, 0.1], 0.03, 0.015, 0x4a8a72);
  return b.build();
}

/**
 * Coloca instancias deterministas sobre un anillo con giro y escala variables.
 *
 * @param THREE módulo three.
 * @param mesh malla instanciada.
 * @param rMin radio interior.
 * @param rMax radio exterior.
 * @param seed semilla.
 * @param scale escala base y variación [base, variación].
 */
function scatter(THREE: Three, mesh: ThreeNs.InstancedMesh, rMin: number, rMax: number, seed: number, scale: readonly [number, number]): void {
  const obj = new THREE.Object3D();
  for (let i = 0; i < mesh.count; i += 1) {
    const [x, z] = ringPoint(i, rMin, rMax, seed);
    const s = scale[0] + rand(i + seed + 40) * scale[1];
    obj.position.set(x, 0, z);
    obj.rotation.set(0, rand(i + seed + 20) * Math.PI * 2, 0);
    obj.scale.set(s, s * (0.85 + rand(i + seed + 60) * 0.4), s);
    obj.updateMatrix();
    mesh.setMatrixAt(i, obj.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/** Añade pinos, rocas y matas de hierba estáticos. */
function addStaticScenery({ THREE, parent, own }: WorldFxArgs): void {
  const lambert = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const pines = own(new THREE.InstancedMesh(own(pineGeometry(THREE)), lambert, PINES));
  scatter(THREE, pines, RING_MIN, RING_MAX, 11, [0.9, 1.1]);
  const tufts = own(new THREE.InstancedMesh(own(tuftGeometry(THREE)), lambert, TUFTS));
  scatter(THREE, tufts, FIELD_MIN, RING_MAX, 31, [0.8, 0.9]);
  const rocks = own(new THREE.InstancedMesh(own(new THREE.IcosahedronGeometry(0.3, 0)), own(new THREE.MeshLambertMaterial({ color: 0x4a5078, flatShading: true })), ROCKS));
  scatter(THREE, rocks, FIELD_MIN, RING_MAX - 2, 51, [0.7, 1.4]);
  for (const m of [pines, tufts, rocks]) {
    m.frustumCulled = false;
    parent.add(m);
  }

  const flowerPos = new Float32Array(FLOWERS * 3);
  const flowerCol = new Float32Array(FLOWERS * 3);
  const tone = new THREE.Color();
  const tones = [0xfaca4b, 0xff8a9a, 0xcfd8ff, 0xffb070];
  for (let i = 0; i < FLOWERS; i += 1) {
    const [x, z] = ringPoint(i, FIELD_MIN, RING_MAX - 2, 71);
    flowerPos.set([x, 0.12, z], i * 3);
    tone.setHex(tones[i % tones.length]);
    flowerCol.set([tone.r, tone.g, tone.b], i * 3);
  }
  const flowerGeo = own(new THREE.BufferGeometry());
  flowerGeo.setAttribute('position', new THREE.BufferAttribute(flowerPos, 3));
  flowerGeo.setAttribute('color', new THREE.BufferAttribute(flowerCol, 3));
  const flowers = new THREE.Points(flowerGeo, own(new THREE.PointsMaterial({ size: 0.13, vertexColors: true })));
  flowers.frustumCulled = false;
  parent.add(flowers);
}

/** Añade las tiendas lejanas y devuelve el material de los resplandores de sus puertas. */
function addTents({ THREE, parent, own }: WorldFxArgs): ThreeNs.PointsMaterial {
  const mat = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const glowPos = new Float32Array(TENTS * 3);
  for (let i = 0; i < TENTS; i += 1) {
    const a = (i / TENTS) * Math.PI * 2 + 0.5 + rand(i + 3) * 0.5;
    const r = 24 + rand(i + 9) * 3;
    const tent = new THREE.Mesh(own(tentGeometry(THREE, TENT_COLORS[i % TENT_COLORS.length])), mat);
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    tent.position.set(x, 0, z);
    tent.rotation.y = Math.atan2(-x, -z);
    tent.scale.setScalar(0.9 + rand(i + 14) * 0.5);
    parent.add(tent);
    const k = tent.scale.x;
    glowPos.set([x + Math.sin(tent.rotation.y) * 0.95 * k, 0.3 * k, z + Math.cos(tent.rotation.y) * 0.95 * k], i * 3);
  }
  const glowGeo = own(new THREE.BufferGeometry());
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  const glowMat = own(new THREE.PointsMaterial({ map: own(glowTexture(THREE)), color: 0xffb860, size: 1.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const glow = new THREE.Points(glowGeo, glowMat);
  glow.frustumCulled = false;
  parent.add(glow);
  return glowMat;
}

/**
 * Crea el paisaje y su vida.
 *
 * @param args escena, grupo del mundo y registro de recursos.
 * @returns animador por fotograma.
 */
export function createBitacoraScenery(args: WorldFxArgs): WorldFx {
  const { THREE, parent, own } = args;
  addStaticScenery(args);
  const doorGlow = addTents(args);
  const glowTex = own(glowTexture(THREE));

  const flyHome = new Float32Array(FIREFLIES * 3);
  for (let i = 0; i < FIREFLIES; i += 1) {
    const [x, z] = ringPoint(i, 2, 22, 81);
    flyHome.set([x, 0.4 + rand(i + 5) * 1.8, z], i * 3);
  }
  const flyGeo = own(new THREE.BufferGeometry());
  flyGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flyHome), 3));
  const flyMat = own(new THREE.PointsMaterial({ map: glowTex, color: 0xd8f070, size: 0.32, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const flies = new THREE.Points(flyGeo, flyMat);
  flies.frustumCulled = false;
  parent.add(flies);
  const flyPos = flyGeo.getAttribute('position');

  const leafMat = own(new THREE.MeshBasicMaterial({ color: 0xc4ae7c, side: THREE.DoubleSide }));
  const leaves = own(new THREE.InstancedMesh(own(new THREE.PlaneGeometry(0.13, 0.17)), leafMat, LEAVES));
  leaves.frustumCulled = false;
  parent.add(leaves);
  const obj = new THREE.Object3D();
  const leafHome = new Float32Array(LEAVES * 2);
  for (let i = 0; i < LEAVES; i += 1) leafHome.set(ringPoint(i, 3, 20, 91), i * 2);
  /** Coloca la hoja `i` en su caída: deriva lateral, cabeceo y giro. */
  const placeLeaf = (i: number, t: number): void => {
    const speed = 0.22 + rand(i + 2) * 0.18;
    const u = (t * speed / FALL_TOP + rand(i + 1)) % 1;
    obj.position.set(leafHome[i * 2] + Math.sin(t * 0.6 + i) * 0.7, FALL_TOP * (1 - u) + 0.1, leafHome[i * 2 + 1] + Math.cos(t * 0.5 + i * 1.3) * 0.7);
    obj.rotation.set(t * 0.9 + i, t * 0.6 + i * 2, Math.sin(t + i) * 0.8);
    obj.updateMatrix();
    leaves.setMatrixAt(i, obj.matrix);
  };
  for (let i = 0; i < LEAVES; i += 1) placeLeaf(i, 0);

  const mistMat = own(new THREE.MeshBasicMaterial({ map: own(mistTexture(THREE)), color: 0x5a64b0, transparent: true, opacity: 0.45, depthWrite: false }));
  const mistGeo = own(new THREE.PlaneGeometry(22, 22));
  mistGeo.rotateX(-Math.PI / 2);
  const mists = Array.from({ length: MISTS }, (_, i) => {
    const m = new THREE.Mesh(mistGeo, mistMat);
    const [x, z] = ringPoint(i, 0, 16, 101);
    m.position.set(x, 0.025 + i * 0.009, z);
    m.rotation.y = rand(i + 7) * Math.PI;
    parent.add(m);
    return { m, x, z, ph: rand(i + 3) * 6.28 };
  });

  return {
    frame(_dt: number, t: number, ctx: WorldFxCtx): void {
      doorGlow.opacity = ctx.error ? 0.35 : 0.65 + 0.3 * smoothNoise(t * 2.2, 4);
      flyMat.color.setHex(ctx.error ? 0xff6a5f : 0xd8f070);
      flyMat.opacity = ctx.calm ? 0.8 : 0.55 + 0.45 * smoothNoise(t * 1.3, 6);
      mistMat.color.setHex(ctx.error ? 0x9a5068 : 0x5a64b0);
      if (ctx.calm) return;
      const gain = ctx.error ? 0 : 0.7 + Math.min(ctx.busy, 3) * 0.3;
      for (let i = 0; i < FIREFLIES; i += 1) {
        const ph = rand(i + 8) * 40;
        flyPos.setXYZ(
          i,
          flyHome[i * 3] + Math.sin(t * 0.4 * gain + ph) * 1.1,
          flyHome[i * 3 + 1] + Math.sin(t * 0.7 * gain + ph * 1.7) * 0.4,
          flyHome[i * 3 + 2] + Math.cos(t * 0.35 * gain + ph) * 1.1,
        );
      }
      flyPos.needsUpdate = true;
      if (!ctx.error) {
        for (let i = 0; i < LEAVES; i += 1) placeLeaf(i, t * gain);
        leaves.instanceMatrix.needsUpdate = true;
      }
      for (const k of mists) {
        k.m.position.x = k.x + Math.sin(t * 0.05 + k.ph) * 2.5;
        k.m.position.z = k.z + Math.cos(t * 0.04 + k.ph) * 2.5;
      }
    },
  };
}
