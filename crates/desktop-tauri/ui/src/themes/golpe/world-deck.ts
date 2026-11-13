/**
 * Cubierta de proyecto del Mundo Golpe: un escenario. Tablas negras con banda roja, filete blanco, candilejas que
 * corren por el borde, un telón de terciopelo partido por el centro (por ahí entra el cable) y un proscenio de
 * cuchillas negras. Con trabajo las candilejas corren y el telón se agita; en fallo parpadean en alarma.
 */
import type { DeckArgs, SkinAnimator, WorldFxCtx } from '../unix/world-fx.ts';
import { boxAt, curtainGeometry, mergeColored, slantPrism } from './world-geo.ts';
import { chaseLevel, rand } from './world-logic.ts';
import { glowTexture, stageTexture } from './world-tex.ts';

const DECK_H = 0.14;
const CURTAIN_H = 0.62;
/** Separación de las candilejas y hueco libre en el centro para el cable. */
const LIGHT_STEP = 0.28;
const GAP = 0.34;

/**
 * Cubierta decorada de un proyecto.
 *
 * @param args grupo del árbol, paleta, centro (x, z) y huella (w × d).
 * @returns animador por fotograma.
 */
export function createGolpeDeck(args: DeckArgs): SkinAnimator | null {
  const { THREE, own, pal, group, x, z, w, d } = args;
  const rig = new THREE.Group();
  rig.position.set(x, 0, z);
  group.add(rig);

  const body = new THREE.Mesh(
    own(mergeColored(THREE, [
      { geo: boxAt(THREE, w, DECK_H, d, 0, DECK_H / 2, 0), color: 0x141110 },
      { geo: boxAt(THREE, w + 0.04, 0.05, 0.06, 0, 0.095, d / 2 + 0.02), color: 0xdd0011 },
      { geo: boxAt(THREE, w + 0.04, 0.05, 0.06, 0, 0.095, -d / 2 - 0.02), color: 0x231e1e },
      { geo: boxAt(THREE, 0.06, 0.05, d + 0.04, w / 2 + 0.02, 0.095, 0), color: 0x231e1e },
      { geo: boxAt(THREE, 0.06, 0.05, d + 0.04, -w / 2 - 0.02, 0.095, 0), color: 0x231e1e },
    ])),
    own(new THREE.MeshLambertMaterial({ vertexColors: true })),
  );
  const stage = own(stageTexture(THREE));
  stage.repeat.set(Math.max(0.3, (w - 0.1) / 3), Math.max(0.3, (d - 0.1) / 1.5));
  const top = new THREE.Mesh(own(new THREE.PlaneGeometry(w - 0.1, d - 0.1)), own(new THREE.MeshBasicMaterial({ map: stage })));
  top.rotation.x = -Math.PI / 2;
  top.position.y = DECK_H + 0.002;
  const tape = new THREE.Mesh(own(new THREE.BoxGeometry(w - 0.1, 0.012, 0.03)), own(new THREE.MeshBasicMaterial({ color: 0xf9f8f5 })));
  tape.position.set(0, DECK_H + 0.004, d / 2 - 0.07);
  rig.add(body, top, tape);

  const spots: number[] = [];
  for (let px = -w / 2 + 0.25; px <= w / 2 - 0.2; px += LIGHT_STEP) if (Math.abs(px) > GAP) spots.push(px);
  const bulbs = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.08, 0.05, 0.06)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), Math.max(1, spots.length));
  bulbs.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  spots.forEach((px, i) => bulbs.setMatrixAt(i, m4.makeTranslation(px, DECK_H + 0.03, d / 2 - 0.13)));
  rig.add(bulbs);

  const cw = (w - GAP * 2) / 2;
  const curtainMat = own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const curtains = [-1, 1].map((side) => {
    const c = curtainGeometry(THREE, cw, CURTAIN_H, Math.max(3, Math.round(cw * 2.6)), 0.05);
    const mesh = new THREE.Mesh(own(c.geo), curtainMat);
    mesh.position.set(side * (GAP + cw / 2), DECK_H, -d / 2 + 0.08);
    rig.add(mesh);
    return c;
  });

  const pillarGeo = own(slantPrism(THREE, 0.12));
  const pillarMat = own(new THREE.MeshLambertMaterial({ color: 0x090707 }));
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.scale.set(0.12, 0.86, 0.12);
    pillar.position.set(side * (w / 2 - 0.05), DECK_H, -d / 2 + 0.06);
    rig.add(pillar);
  }
  const pelmet = new THREE.Mesh(
    own(mergeColored(THREE, [
      { geo: boxAt(THREE, w - 0.1, 0.1, 0.09, 0, 0, 0), color: 0x090707 },
      { geo: boxAt(THREE, w - 0.1, 0.022, 0.095, 0, -0.03, 0.002), color: 0xdd0011 },
    ])),
    own(new THREE.MeshLambertMaterial({ vertexColors: true })),
  );
  pelmet.position.set(0, DECK_H + CURTAIN_H + 0.12, -d / 2 + 0.06);
  rig.add(pelmet);

  const poolMat = own(new THREE.MeshBasicMaterial({
    color: 0xff4050, map: own(glowTexture(THREE)), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const pool = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, DECK_H + 0.006, 0.05);
  pool.scale.set(w * 0.95, d * 0.95, 1);
  rig.add(pool);

  const col = new THREE.Color();
  const warm = new THREE.Color(0xfff0e0);
  const alarm = new THREE.Color(pal.moodAccent.error);
  let sway = 0;
  let last = -1;

  return {
    frame(t: number, ctx: WorldFxCtx): void {
      const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      const busy = Math.min(1, ctx.busy / 3);
      const live = ctx.calm ? 0 : 1;
      sway += dt * live * (ctx.error ? 4 : 0.8 + 1.6 * busy);
      const shake = ctx.error && !ctx.calm ? 0.035 : 0;
      for (const c of curtains) c.update(sway, 0.012 + 0.03 * busy + shake);

      const clock = ctx.calm ? 0 : t;
      spots.forEach((_, i) => {
        if (ctx.error) {
          col.copy(rand(i * 3.7 + Math.floor(clock * 12)) > 0.45 ? alarm : warm).multiplyScalar(rand(i + Math.floor(clock * 12) * 5) > 0.3 ? 1 : 0.12);
        } else if (ctx.busy > 0) {
          col.copy(warm).multiplyScalar(0.3 + 0.7 * chaseLevel(i, spots.length, clock, 5 + 4 * busy, 4));
        } else {
          col.copy(warm).multiplyScalar(0.55);
        }
        bulbs.setColorAt(i, col);
      });
      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
      poolMat.color.setHex(ctx.error ? pal.moodAccent.error : 0xff4050);
      poolMat.opacity = ctx.error ? 0.3 + 0.12 * Math.sin(clock * 18) : 0.2 + 0.14 * busy + 0.02 * Math.sin(clock * 2);
    },
  };
}
