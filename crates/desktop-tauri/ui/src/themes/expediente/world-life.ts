/**
 * Vida suelta del Mundo Expediente: hojas de informe que el viento arrastra en círculos por la plaza (más rápido
 * cuanto más trabajo hay), dados olvidados sobre los adoquines y pavesas de cigarrillo que suben y se apagan. En reposo
 * (`calm`) todo queda quieto; en fallo las pavesas se vuelven rojas y las hojas dejan de volar.
 */
import { dieGeometry } from './world-geo.ts';
import { dieAtlas, glowTexture, typedTexture } from './world-tex.ts';
import { rand, shared, type Kit, type Mood } from './world-kit.ts';
import type { Layer } from './world-sky.ts';

const PAPERS = 26;
const FLOOR_DICE = 12;
const EMBERS = 36;
const EMBER_R = 15;
const EMBER_RISE = 6;

/**
 * Crea las hojas al viento, los dados de la calle y las pavesas.
 *
 * @param kit three, registro de recursos, paleta y grupo del decorado.
 * @returns capa animada.
 */
export function createLife(kit: Kit): Layer {
  const { THREE, own, root } = kit;
  const plane = shared('ex:plane', () => new THREE.PlaneGeometry(1, 1), own);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const papers = own(new THREE.InstancedMesh(plane, own(new THREE.MeshLambertMaterial({ map: shared('ex:typed', () => typedTexture(THREE), own), side: THREE.DoubleSide })), PAPERS));
  papers.frustumCulled = false;
  root.add(papers);
  const flyers = Array.from({ length: PAPERS }, (_, i) => ({
    r: 9 + rand(i + 1) * 20,
    a: rand(i + 2) * Math.PI * 2,
    h: 0.7 + rand(i + 3) * 3.2,
    w: 0.05 + rand(i + 4) * 0.07,
    spin: 1.4 + rand(i + 5) * 2.2,
    ph: rand(i + 6) * 6.28,
  }));

  const dice = own(new THREE.InstancedMesh(shared('ex:die', () => dieGeometry(THREE), own), own(new THREE.MeshLambertMaterial({ map: shared('ex:die-atlas', () => dieAtlas(THREE), own) })), FLOOR_DICE));
  dice.frustumCulled = false;
  for (let i = 0; i < FLOOR_DICE; i += 1) {
    const a = rand(i + 40) * Math.PI * 2;
    const r = 16 + rand(i + 41) * 14;
    const s = 0.22 + rand(i + 42) * 0.1;
    quat.setFromEuler(eul.set(0, rand(i + 43) * 6.28, Math.floor(rand(i + 44) * 4) * (Math.PI / 2)));
    dice.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * r, s / 2, Math.sin(a) * r), quat, scl.setScalar(s)));
  }
  root.add(dice);

  const emberPos = new Float32Array(EMBERS * 3);
  const emberCol = new Float32Array(EMBERS * 3);
  const embers = Array.from({ length: EMBERS }, (_, i) => {
    const a = rand(i + 60) * Math.PI * 2;
    return { x: Math.cos(a) * Math.sqrt(rand(i + 61)) * EMBER_R, z: Math.sin(a) * Math.sqrt(rand(i + 61)) * EMBER_R, v: 0.25 + rand(i + 62) * 0.35, ph: rand(i + 63), sway: rand(i + 64) * 6 };
  });
  const emberGeo = own(new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(emberCol, 3));
  const emberPts = new THREE.Points(emberGeo, own(new THREE.PointsMaterial({ size: 0.34, map: shared('ex:glow', () => glowTexture(THREE), own), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
  emberPts.frustumCulled = false;
  root.add(emberPts);
  const warm = new THREE.Color(0xffa04a);
  const hot = new THREE.Color(0xff4a3a);
  const tint = new THREE.Color();
  const flat = new THREE.Quaternion();
  let calmDone = false;
  let lastError = false;

  /** Coloca hojas y pavesas en el instante `t`. */
  const place = (t: number, mood: Mood): void => {
    const wind = mood.error ? 0 : 0.6 + Math.min(mood.busy, 4) * 0.35;
    const clock = mood.calm ? 0 : t;
    flyers.forEach((f, i) => {
      const a = f.a + clock * f.w * wind;
      const lift = mood.calm ? 0 : Math.sin(clock * 0.9 + f.ph) * 0.35;
      flat.setFromEuler(eul.set(clock * f.spin * 0.4 * wind + f.ph, a + clock * f.spin * 0.25 * wind, Math.sin(clock * f.spin + f.ph) * 0.8 * (mood.calm ? 0 : 1)));
      papers.setMatrixAt(i, m4.compose(pos.set(Math.cos(a) * f.r, f.h + lift, Math.sin(a) * f.r), flat, scl.set(0.42, 0.58, 1)));
    });
    papers.instanceMatrix.needsUpdate = true;
    tint.copy(mood.error ? hot : warm);
    embers.forEach((e, i) => {
      const u = (clock * e.v / EMBER_RISE + e.ph) % 1;
      const fade = Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(clock * 6 + i * 2.3));
      emberPos[i * 3] = e.x + Math.sin(clock * 0.8 + e.sway) * 0.5;
      emberPos[i * 3 + 1] = 0.3 + u * EMBER_RISE;
      emberPos[i * 3 + 2] = e.z + Math.cos(clock * 0.7 + e.sway) * 0.5;
      emberCol[i * 3] = tint.r * fade;
      emberCol[i * 3 + 1] = tint.g * fade;
      emberCol[i * 3 + 2] = tint.b * fade;
    });
    emberGeo.getAttribute('position').needsUpdate = true;
    emberGeo.getAttribute('color').needsUpdate = true;
  };

  return {
    frame(_dt, t, mood) {
      if (mood.calm && calmDone && mood.error === lastError) return;
      place(t, mood);
      calmDone = mood.calm;
      lastError = mood.error;
    },
  };
}
