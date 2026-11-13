/**
 * Mundo 3D de la piel Glass (Neo Wiwo): beige, azul y lima. Un escritorio de papel cuadriculado bajo un cielo
 * periwinkle con nubes; el Thinking Orb en la raíz, monolitos de cristal por sesión, bandejas de cerámica por
 * proyecto y fibras de luz por cables. Alrededor flotan ventanas de cristal con burbujas de chat, bokeh de colores de
 * marca y motas que suben. Esta atmósfera se crea una vez por escena; el resto de piezas vive en `world-*.ts`.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';
import { G, approach, glowTexture, rand } from './world-core.ts';
import { cardTexture, floorTexture, skyTexture } from './world-tex.ts';

export { createGlassDeck } from './world-deck.ts';
export { createGlassRoot } from './world-root.ts';
export { createGlassTowerSkin } from './world-tower.ts';
export { createGlassWires } from './world-wires.ts';

const FLOOR_TILE = 4;
const CARDS = 10;
const BOKEH = 36;
const MOTES = 90;
const SKY_R = 60;
/** Tinte multiplicativo del cielo y del suelo cuando hay fallo (arrastra la niebla con él). */
const ERROR_TINT = 0xffe0da;

/** Reparte `n` puntos deterministas en un anillo y devuelve sus posiciones. */
function scatter(n: number, rMin: number, rMax: number, yMin: number, yMax: number, salt: number): Float32Array {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    const ang = rand(i * 3 + salt) * Math.PI * 2;
    const r = rMin + rand(i * 3 + salt + 1) * (rMax - rMin);
    a.set([Math.cos(ang) * r, yMin + rand(i * 3 + salt + 2) * (yMax - yMin), Math.sin(ang) * r], i * 3);
  }
  return a;
}

/**
 * @param args contexto de escena (three, escena, cámara, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createGlassFx({ THREE, scene, camera, parent, own, pal, floor }: WorldFxArgs): WorldFx {
  const root = new THREE.Group();
  parent.add(root);

  const skyMat = own(new THREE.MeshBasicMaterial({ map: own(skyTexture(THREE, pal.clear)), side: THREE.BackSide, fog: false, depthWrite: false }));
  const sky = new THREE.Mesh(own(new THREE.SphereGeometry(SKY_R, 32, 16)), skyMat);
  sky.renderOrder = -2;
  sky.frustumCulled = false;
  root.add(sky);

  const floorTex = own(floorTexture(THREE));
  floorTex.repeat.set(60 / FLOOR_TILE, 60 / FLOOR_TILE);
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  floorMat.map = floorTex;
  floorMat.color.setHex(0xffffff);
  floorMat.needsUpdate = true;

  const glow = own(glowTexture(THREE, 1.3));
  const poolMat = own(new THREE.MeshBasicMaterial({ map: glow, color: G.blue300, transparent: true, opacity: 0.2, depthWrite: false }));
  const pool = new THREE.Mesh(own(new THREE.PlaneGeometry(30, 30)), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.003;
  root.add(pool);

  const cardMats = [0, 1, 2].map((i) => own(new THREE.MeshBasicMaterial({ map: own(cardTexture(THREE, i)), transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.85 })));
  const cardGeo = own(new THREE.PlaneGeometry(4.2, 2.9));
  const cards = Array.from({ length: CARDS }, (_, i) => {
    const mesh = new THREE.Mesh(cardGeo, cardMats[i % 3]);
    const a = (i / CARDS) * Math.PI * 2 + rand(i + 5) * 0.5;
    const r = 19 + rand(i + 6) * 8;
    const y = 3.2 + rand(i + 7) * 5.5;
    mesh.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    mesh.rotation.y = Math.PI / 2 - a;
    mesh.scale.setScalar(0.8 + rand(i + 8) * 0.7);
    root.add(mesh);
    return { mesh, y, phase: rand(i + 9) * 6.28, a, r };
  });

  const bokehPos = scatter(BOKEH, 14, 34, 1, 11, 100);
  const bokehBase = Float32Array.from(bokehPos);
  const bokehGeo = own(new THREE.BufferGeometry());
  bokehGeo.setAttribute('position', new THREE.BufferAttribute(bokehPos, 3));
  const bokehCols = new Float32Array(BOKEH * 3);
  const c3 = new THREE.Color();
  const bokehInks = [G.blue300, G.lime, G.lilac, G.white, G.blue];
  for (let i = 0; i < BOKEH; i += 1) c3.setHex(bokehInks[i % bokehInks.length]).toArray(bokehCols, i * 3);
  bokehGeo.setAttribute('color', new THREE.BufferAttribute(bokehCols, 3));
  const bokehMat = own(new THREE.PointsMaterial({ map: glow, size: 5.5, vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, sizeAttenuation: true }));
  const bokeh = new THREE.Points(bokehGeo, bokehMat);
  bokeh.frustumCulled = false;
  root.add(bokeh);

  const motePos = scatter(MOTES, 1.5, 12, 0.2, 4.5, 300);
  const moteBase = Float32Array.from(motePos);
  const moteGeo = own(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteCols = new Float32Array(MOTES * 3);
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCols, 3));
  /** Pinta las motas con los colores de marca o, en fallo, con rojo y ámbar. */
  const paintMotes = (error: boolean): void => {
    for (let i = 0; i < MOTES; i += 1) c3.setHex(error ? (i % 2 === 0 ? G.red : G.amber) : i % 3 === 0 ? G.lime : i % 3 === 1 ? G.blue : G.blue300).toArray(moteCols, i * 3);
    moteGeo.attributes.color.needsUpdate = true;
  };
  paintMotes(false);
  const moteMat = own(new THREE.PointsMaterial({ map: own(glowTexture(THREE)), size: 0.16, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true }));
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  root.add(motes);

  const fog = scene.fog as ThreeNs.Fog | null;
  const fogBase = new THREE.Color(pal.clear);
  const fogError = fogBase.clone().multiply(new THREE.Color(ERROR_TINT));
  const tintError = new THREE.Color(ERROR_TINT);
  const white = new THREE.Color(0xffffff);
  let err = 0;
  let flow = 0;
  let wasError = false;

  return {
    frame(dt, t, ctx) {
      sky.position.set(camera.position.x, 0, camera.position.z);
      err = approach(err, ctx.error ? 1 : 0, 3, dt);
      skyMat.color.copy(white).lerp(tintError, err);
      floorMat.color.copy(white).lerp(tintError, err);
      poolMat.color.setHex(ctx.error ? G.red : ctx.busy > 0 ? G.lime : G.blue300);
      poolMat.opacity = 0.2 + Math.min(ctx.busy, 3) * 0.04 + err * 0.08;
      if (fog) fog.color.copy(fogBase).lerp(fogError, err);
      if (ctx.error !== wasError) {
        wasError = ctx.error;
        paintMotes(ctx.error);
      }

      const motion = ctx.calm ? 0 : 1;
      flow += dt * motion * (0.35 + Math.min(ctx.busy, 4) * 0.25 + (ctx.error ? -0.2 : 0));
      for (const c of cards) {
        c.mesh.position.y = c.y + Math.sin(t * 0.35 + c.phase) * 0.35 * motion;
        const drift = Math.sin(t * 0.07 + c.phase) * 0.05 * motion;
        c.mesh.position.x = Math.cos(c.a + drift) * c.r;
        c.mesh.position.z = Math.sin(c.a + drift) * c.r;
      }
      for (const m of cardMats) m.opacity = ctx.error ? 0.6 : 0.85;
      for (let i = 0; i < BOKEH; i += 1) bokehPos[i * 3 + 1] = bokehBase[i * 3 + 1] + Math.sin(t * 0.2 * motion + rand(i + 400) * 6.28) * 0.6;
      bokehGeo.attributes.position.needsUpdate = true;
      for (let i = 0; i < MOTES; i += 1) {
        const life = (flow * (0.12 + rand(i + 7) * 0.1) + rand(i + 11)) % 1;
        motePos[i * 3] = moteBase[i * 3] + Math.sin(flow * 0.9 + i) * 0.25;
        motePos[i * 3 + 1] = moteBase[i * 3 + 1] * 0.4 + life * 5;
        motePos[i * 3 + 2] = moteBase[i * 3 + 2] + Math.cos(flow * 0.8 + i * 1.3) * 0.25;
      }
      moteGeo.attributes.position.needsUpdate = true;
    },
  };
}
