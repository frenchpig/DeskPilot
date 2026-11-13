/**
 * Cielo y tiempo del Mundo Expediente: la bóveda nocturna de Martinaise (luna, estrellas, nubes de acuarela y calima
 * ocre) que sigue a la cámara, bancos de niebla rasante que derivan por la plaza, llovizna fina y gaviotas que giran
 * sobre el puerto. En fallo el cielo se tiñe de vino; en reposo (`calm`) no hay lluvia ni deriva ni vuelo.
 */
import type * as ThreeNs from 'three';
import { shared, rand, type Kit, type Mood } from './world-kit.ts';
import { mistTexture, skyTexture } from './world-tex.ts';

const SKY_R = 52;
const MIST = 7;
const DROPS = 170;
const RAIN_R = 20;
const RAIN_H = 12;
const GULLS = 4;

/** Capa animada del mundo. */
export interface Layer {
  frame(dt: number, t: number, mood: Mood): void;
}

/** Ala de gaviota: un triángulo que se abre desde el cuerpo. */
function wingGeometry(THREE: Kit['THREE']): ThreeNs.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0.16, 0, 0, -0.12, 0.62, 0.05, -0.05]), 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Crea el cielo, la niebla, la lluvia y las gaviotas.
 *
 * @param kit three, registro de recursos, paleta y grupo del decorado.
 * @param camera cámara de la escena (la bóveda la sigue).
 * @returns capa animada.
 */
export function createSky(kit: Kit, camera: ThreeNs.Camera): Layer {
  const { THREE, own, root } = kit;
  const sky = new THREE.Mesh(
    own(new THREE.SphereGeometry(SKY_R, 36, 18)),
    own(new THREE.MeshBasicMaterial({ map: shared('ex:sky', () => skyTexture(THREE), own), side: THREE.BackSide, fog: false, depthWrite: false })),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  root.add(sky);
  const skyMat = sky.material as ThreeNs.MeshBasicMaterial;
  const errorTint = new THREE.Color(1, 0.66, 0.66);
  const white = new THREE.Color(1, 1, 1);

  const mistGeo = shared('ex:plane', () => new THREE.PlaneGeometry(1, 1), own);
  const mistTex = shared('ex:mist', () => mistTexture(THREE), own);
  const banks = Array.from({ length: MIST }, (_, i) => {
    const mat = own(new THREE.MeshBasicMaterial({ map: mistTex, color: 0x9db6c2, transparent: true, opacity: 0.1 + rand(i + 2) * 0.05, depthWrite: false }));
    const mesh = new THREE.Mesh(mistGeo, mat);
    const a = (i / MIST) * Math.PI * 2 + rand(i) * 0.6;
    const r = 4 + rand(i + 5) * 16;
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(13 + rand(i + 9) * 11);
    root.add(mesh);
    return { mesh, x: Math.cos(a) * r, z: Math.sin(a) * r * 0.8, y: 0.16 + (i % 3) * 0.12, ph: rand(i + 13) * 6 };
  });

  const rainPos = new Float32Array(DROPS * 6);
  const drops = Array.from({ length: DROPS }, (_, i) => {
    const a = rand(i + 3) * Math.PI * 2;
    return { x: Math.cos(a) * Math.sqrt(rand(i + 8)) * RAIN_R, z: Math.sin(a) * Math.sqrt(rand(i + 8)) * RAIN_R * 0.8, y: rand(i + 17) * RAIN_H, v: 9 + rand(i + 21) * 4 };
  });
  const rainGeo = own(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, own(new THREE.LineBasicMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.22, depthWrite: false })));
  rain.frustumCulled = false;
  root.add(rain);

  const wing = own(wingGeometry(THREE));
  const wingMat = own(new THREE.MeshBasicMaterial({ color: 0xe6dfc9, side: THREE.DoubleSide }));
  const gulls = Array.from({ length: GULLS }, (_, i) => {
    const holder = new THREE.Group();
    const left = new THREE.Mesh(wing, wingMat);
    const right = new THREE.Mesh(wing, wingMat);
    right.scale.x = -1;
    holder.add(left, right);
    root.add(holder);
    return { holder, left, right, r: 14 + rand(i + 4) * 10, h: 7 + rand(i + 6) * 4, w: (0.12 + rand(i + 9) * 0.08) * (i % 2 ? -1 : 1), ph: rand(i + 2) * 6 };
  });

  const tint = new THREE.Color();
  let calmDone = false;
  let err = 0;

  /** Coloca las gaviotas, bancos de niebla y gotas en el instante `t`. */
  const place = (dt: number, t: number, calm: boolean): void => {
    banks.forEach((b, i) => {
      b.mesh.position.set(b.x + (calm ? 0 : Math.sin(t * 0.05 + b.ph) * 2.2), b.y, b.z + (calm ? 0 : Math.cos(t * 0.04 + b.ph) * 1.4));
      b.mesh.rotation.z = calm ? 0 : t * 0.01 * (i % 2 ? 1 : -1);
    });
    gulls.forEach((g, i) => {
      const a = g.ph + (calm ? 0 : t * g.w);
      g.holder.position.set(Math.cos(a) * g.r, g.h + (calm ? 0 : Math.sin(t * 0.7 + i) * 0.5), Math.sin(a) * g.r);
      g.holder.rotation.y = -a + (g.w > 0 ? 0 : Math.PI);
      const flap = calm ? 0.25 : Math.sin(t * 5 + i * 2) * 0.55 + 0.1;
      g.left.rotation.z = flap;
      g.right.rotation.z = -flap;
    });
    if (calm) return;
    drops.forEach((d, i) => {
      d.y -= d.v * dt;
      if (d.y < 0) d.y += RAIN_H;
      const k = i * 6;
      rainPos[k] = d.x;
      rainPos[k + 1] = d.y;
      rainPos[k + 2] = d.z;
      rainPos[k + 3] = d.x + 0.04;
      rainPos[k + 4] = d.y + 0.28;
      rainPos[k + 5] = d.z;
    });
    rainGeo.getAttribute('position').needsUpdate = true;
  };

  return {
    frame(dt, t, mood) {
      sky.position.copy(camera.position);
      err += ((mood.error ? 1 : 0) - err) * (1 - Math.exp(-dt * 2.5));
      skyMat.color.copy(tint.copy(white).lerp(errorTint, err));
      rain.visible = !mood.calm;
      if (mood.calm && calmDone) return;
      place(dt, t, mood.calm);
      calmDone = mood.calm;
    },
  };
}
