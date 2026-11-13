/**
 * Torre de sesión del Mundo Glass: un monolito de cristal en tres turnos apilados (cada uno con tapa de cerámica) sobre
 * un pedestal con anillo de luz. Dentro corre el hilo de la conversación (burbujas que suben al trabajar), y encima
 * flota un Thinking Orb unido por un haz: el orbe habla por el estado. Los turnos siguen los desplazamientos de fallo
 * de `scene.ts` (se descolocan), así que en error el cristal se parte y el orbe se vuelve rojo.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { G, MOOD_COLOR, approach, glowTexture, moodOf, rand, slabGeometry, type Mood } from './world-core.ts';
import { createOrb, type OrbFrame } from './world-orb.ts';
import { CORE_ROWS, CORE_ROW_H, coreTexture, swirlTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Alto del pedestal sobre el que se apoya la columna. */
const PLINTH_H = 0.05;
/** Anchos de cada turno (la torre se afina hacia arriba) y de su núcleo. */
const GIRTH = [0.72, 0.66, 0.6] as const;
const CORE_W = [0.5, 0.45, 0.4] as const;
const ORB_R = 0.2;
const CORE_TINT: Readonly<Record<Mood, number>> = { idle: 0x9a9cc8, busy: 0xffffff, waiting: 0xffd9a0, error: 0xff8a80 };

/** Caja unidad cuyo mapeado vertical ocupa el tercio `tier` de la textura (el hilo continúa entre turnos). */
function tierCoreGeometry(THREE: Three, tier: number): ThreeNs.BoxGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setY(i, (tier + uv.getY(i)) / 3);
  return geo;
}

/**
 * Viste la torre de una sesión como monolito de cristal con Thinking Orb.
 *
 * @param args grupo de la torre, piezas de la torre base (se ocultan) y registro de recursos.
 * @returns piel con `update` por fotograma.
 */
export function createGlassTowerSkin({ THREE, own, group, segs, cap }: TowerSkinArgs): TowerSkin {
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const s of segs) s.visible = false;
  cap.visible = false;

  const plinth = new THREE.Mesh(
    own(slabGeometry(THREE, 0.96, 0.96, 0.2, PLINTH_H, 0.012)),
    own(new THREE.MeshLambertMaterial({ color: G.paper })),
  );
  plinth.position.y = PLINTH_H / 2;
  const ringMat = own(new THREE.MeshBasicMaterial({ color: G.blue300, transparent: true, opacity: 0.7, depthWrite: false }));
  const ring = new THREE.Mesh(own(new THREE.RingGeometry(0.4, 0.44, 56)), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = PLINTH_H + 0.003;
  const shadowMat = own(new THREE.MeshBasicMaterial({
    map: own(glowTexture(THREE)), color: G.ink, transparent: true, opacity: 0.16, depthWrite: false,
  }));
  const shadow = new THREE.Mesh(own(new THREE.PlaneGeometry(1.5, 1.5)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  group.add(shadow, plinth, ring);

  const unit = own(slabGeometry(THREE, 1, 1, 0.2, 1));
  const edgeGeo = own(new THREE.EdgesGeometry(unit, 35));
  const glassMat = own(new THREE.MeshPhongMaterial({
    color: 0x9fa2ff, specular: 0xffffff, shininess: 110, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
  }));
  const edgeMat = own(new THREE.LineBasicMaterial({ color: G.blue, transparent: true, opacity: 0.55 }));
  const coreTex = own(coreTexture(THREE));
  const coreMat = own(new THREE.MeshBasicMaterial({ map: coreTex, color: CORE_TINT.idle }));
  const lidGeo = own(slabGeometry(THREE, 1, 1, 0.22, 0.022, 0.006));
  const lidMat = own(new THREE.MeshPhongMaterial({ color: 0xe4e4ff, specular: 0xffffff, shininess: 80, transparent: true, opacity: 0.8 }));
  const tiers = [0, 1, 2].map((i) => {
    const holder = new THREE.Group();
    const glass = new THREE.Mesh(unit, glassMat);
    glass.add(new THREE.LineSegments(edgeGeo, edgeMat));
    const core = new THREE.Mesh(own(tierCoreGeometry(THREE, i)), coreMat);
    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.scale.set(GIRTH[i] + 0.015, 1, GIRTH[i] + 0.015);
    holder.add(core, glass, lid);
    group.add(holder);
    return { holder, glass, core, lid };
  });

  const orb = createOrb({ THREE, own, radius: ORB_R, swirl: own(swirlTexture(THREE)), rings: 2, sparks: 6, seed: rand(group.position.x * 3 + group.position.z) * 6 });
  group.add(orb.group);
  const beamMat = own(new THREE.MeshBasicMaterial({ color: G.lime, transparent: true, opacity: 0.4, depthWrite: false }));
  const beam = new THREE.Mesh(own(new THREE.CylinderGeometry(0.012, 0.012, 1, 6)), beamMat);
  group.add(beam);

  const frame: OrbFrame = { t: 0, dt: 0, mood: 'idle', calm, dim: false, drive: 1, accent: 0 };
  const tint = new THREE.Color(CORE_TINT.idle);
  const want = new THREE.Color();
  let scroll = 0;
  let boost = 0;

  return {
    update(p: TowerPulse): void {
      const mood = moodOf(p.broken, p.working, p.waiting);
      const sh = p.h / 3;
      const motion = calm ? 0 : 1;
      for (let i = 0; i < 3; i += 1) {
        const t = tiers[i];
        const seg = segs[i];
        t.holder.position.set(seg.position.x, seg.position.y + PLINTH_H, seg.position.z);
        t.holder.rotation.z = seg.rotation.z;
        t.glass.scale.set(GIRTH[i], sh * 0.98, GIRTH[i]);
        t.core.scale.set(CORE_W[i], sh * 0.94, CORE_W[i]);
        t.lid.position.y = sh * 0.49 + 0.012;
      }
      const top = tiers[2].holder.position;
      const topY = top.y + sh * 0.49 + 0.04;

      const rate = mood === 'busy' ? 1 : mood === 'idle' ? 0.07 : 0;
      scroll = (scroll + (p.dt * rate * motion * 0.8) / (CORE_ROWS * CORE_ROW_H)) % 1;
      coreTex.repeat.y = p.h / (CORE_ROW_H * CORE_ROWS);
      coreTex.offset.y = -scroll;
      coreTex.offset.x = mood === 'error' && !calm ? (rand(Math.floor(p.t * 16) + p.seed) - 0.5) * 0.12 : 0;
      const flicker = mood === 'error' ? 0.7 + 0.3 * rand(Math.floor(p.t * 12) + p.seed) : mood === 'waiting' ? 0.75 + 0.25 * Math.sin(p.t * 3.2 + p.seed) : 1;
      tint.lerp(want.setHex(CORE_TINT[mood]), 1 - Math.exp(-6 * p.dt));
      coreMat.color.copy(tint).multiplyScalar((p.dim ? 0.55 : 1) * flicker);
      glassMat.opacity = p.dim ? 0.22 : p.active ? 0.4 : 0.34;
      edgeMat.opacity = p.dim ? 0.25 : p.active ? 0.85 : 0.55;

      boost = approach(boost, mood === 'busy' ? 1 : 0, 3, p.dt);
      const bob = calm ? 0 : Math.sin(p.t * (1.1 + boost) + p.seed) * 0.03;
      const lift = ORB_R * 1.9 + 0.1;
      orb.group.position.set(top.x * 1.4, topY + lift + bob, top.z * 1.4);
      orb.group.scale.setScalar(p.active ? 1.18 : 1);
      frame.t = p.t;
      frame.dt = p.dt;
      frame.mood = mood;
      frame.dim = p.dim;
      frame.accent = mood === 'idle' ? p.accent : 0;
      orb.frame(frame);

      beam.position.set(top.x * 0.7, topY + lift * 0.5 + bob * 0.5, top.z * 0.7);
      beam.scale.set(1, Math.max(0.02, lift - ORB_R * 1.1), 1);
      beamMat.color.setHex(MOOD_COLOR[mood]);
      beamMat.opacity = p.dim ? 0.1 : mood === 'busy' ? 0.35 + 0.35 * Math.sin(p.t * 9 + p.seed) ** 2 : 0.25;

      ringMat.color.setHex(mood === 'idle' ? (p.active ? G.blue : p.accent) : MOOD_COLOR[mood]);
      ringMat.opacity = p.dim ? 0.2 : p.active ? 1 : 0.6;
      ring.scale.setScalar(1 + (mood === 'busy' && !calm ? 0.05 * Math.sin(p.t * 6 + p.seed) : 0));
      shadowMat.opacity = p.dim ? 0.1 : 0.16;
    },
  };
}
