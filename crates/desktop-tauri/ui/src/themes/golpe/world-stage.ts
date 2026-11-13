/**
 * Decorado del Mundo Golpe: el teatro que rodea al escenario. Suelo de tablas negras con trama roja, cúpula con
 * siluetas de papel cortado y el cartel «GOLPE DE TEATRO», dos telones de terciopelo en los laterales, seis focos
 * que barren el escenario con su charco de luz y una luz roja sobre la raíz. Con trabajo los focos convergen y
 * aceleran; en fallo se vuelven rojos y nerviosos; en reposo (`calm`) quedan fijos.
 */
import type * as ThreeNs from 'three';
import type { WorldFxArgs } from '../unix/world-fx.ts';
import type { FxPart } from './world-fx.ts';
import { beamGeometry } from './world-geo.ts';
import { rand } from './world-logic.ts';
import { beamTexture, curtainTexture, domeTexture, floorTexture, glowTexture, skyTexture } from './world-tex.ts';

const SPOTS = 6;
const SPOT_HEIGHT = 13;
const SPOT_LENGTH = 14;
const SPOT_RADIUS = 1.8;
/** Z de la raíz en el trazado (`ROW_Z.root`), para su luz roja. */
const ROOT_Z = -3.8;

/**
 * Monta cielo, suelo, cúpula, telones, focos y luz de la raíz.
 *
 * @param args contexto de escena de la atmósfera.
 * @returns parte animable (`err` = 0–1 suavizado del fallo).
 */
export function createStage(args: WorldFxArgs): FxPart {
  const { THREE, scene, parent, own, pal, floor } = args;
  scene.background = own(skyTexture(THREE, pal.clear));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  const floorTex = own(floorTexture(THREE, pal.floor));
  floorTex.repeat.set(20, 20);
  floorMat.map = floorTex;
  floorMat.color.setHex(0xffffff);
  floorMat.needsUpdate = true;

  const set = new THREE.Group();
  parent.add(set);

  const domeMat = own(new THREE.MeshBasicMaterial({ map: own(domeTexture(THREE)), side: THREE.BackSide, fog: false, depthWrite: false }));
  const dome = new THREE.Mesh(own(new THREE.CylinderGeometry(55, 55, 36, 48, 1, true)), domeMat);
  dome.position.y = 12;
  set.add(dome);

  const wallTex = own(curtainTexture(THREE));
  wallTex.repeat.set(5, 1);
  const wallMat = own(new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.DoubleSide }));
  const wallGeo = own(new THREE.PlaneGeometry(70, 13));
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(side * 30, 6.5, -8);
    wall.rotation.y = -side * Math.PI / 2;
    set.add(wall);
  }

  const beamTex = own(beamTexture(THREE));
  const beamGeo = own(beamGeometry(THREE, SPOT_LENGTH, SPOT_RADIUS, true));
  const poolGeo = own(new THREE.PlaneGeometry(1, 1));
  const poolTex = own(glowTexture(THREE));
  const white = new THREE.Color(0xfff0e8);
  const hot = new THREE.Color(0xff2030);
  const alarm = new THREE.Color(pal.moodAccent.error);
  const spots = Array.from({ length: SPOTS }, (_, i) => {
    const warm = i % 2 === 0;
    const mk = (map: ThreeNs.Texture, opacity: number, extra: ThreeNs.MeshBasicMaterialParameters): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
      map, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, ...extra,
    }));
    const beamMat = mk(beamTex, 0.1, { side: THREE.DoubleSide, fog: false });
    const poolMat = mk(poolTex, 0.2, {});
    const a = (i / SPOTS) * Math.PI * 2;
    const rig = new THREE.Group();
    rig.position.set(Math.cos(a) * 10, SPOT_HEIGHT, Math.sin(a) * 10 - 2);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    rig.add(beam);
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.scale.setScalar(SPOT_RADIUS * 2.6);
    set.add(rig, pool);
    return { rig, beam, pool, beamMat, poolMat, warm, ph: rand(i + 141) * 6.28, rx: 3 + rand(i + 142) * 4, rz: 2 + rand(i + 143) * 3, sp: 0.18 + rand(i + 144) * 0.14 };
  });

  const glow = new THREE.PointLight(0xdd0011, 9, 9, 2);
  glow.position.set(0, 1.4, ROOT_Z);
  set.add(glow);

  const target = new THREE.Vector3();
  const col = new THREE.Color();
  let phase = 0;
  return {
    frame(dt, t, ctx, err) {
      const busy = Math.min(1, ctx.busy / 3);
      phase += ctx.calm ? 0 : dt * (1 + 1.6 * busy + 2.2 * err);
      const tint = 1 - 0.45 * err;
      floorMat.color.setRGB(1, tint, tint);
      domeMat.color.setRGB(1, tint, tint);
      for (const s of spots) {
        const q = phase * s.sp + s.ph;
        const converge = 1 - 0.55 * busy;
        target.set(Math.sin(q) * s.rx * converge, 0, 0.8 + Math.cos(q * 0.8 + s.ph) * s.rz * converge + (ctx.calm ? 0 : err * Math.sin(t * 25 + s.ph) * 0.5));
        s.rig.lookAt(target);
        const k = s.rig.position.distanceTo(target) / SPOT_LENGTH;
        s.beam.scale.setScalar(k);
        s.pool.position.set(target.x, 0.02, target.z);
        col.copy(s.warm ? white : hot).lerp(alarm, err);
        s.beamMat.color.copy(col);
        s.poolMat.color.copy(col);
        s.beamMat.opacity = 0.075 + 0.04 * busy + 0.03 * err;
        s.poolMat.opacity = 0.16 + 0.1 * busy;
      }
      glow.intensity = ctx.calm ? 9 : 8 + 4 * busy + err * (rand(Math.floor(t * 14)) > 0.4 ? 6 : -5);
      glow.color.setHex(ctx.error ? pal.moodAccent.error : 0xdd0011);
    },
  };
}
