/**
 * Piel de la torre Verbos: cada sesión es un faro-atalaya sobre un muelle de madera, con su islote, franjas rojas y crema,
 * ventanas y una linterna cuyo haz barre el mar. El cuerpo crece con la altura de la torre. Estados: trabajando = haz
 * rápido, ventanas en cadena y reloj de arena de SCUMM sobre la linterna; esperando = haz que late en amarillo y un «?»;
 * fallo = faro que se inclina, llamas, haz roto y calavera roja; reposo = haz lento y tenue. La activa brilla más y las
 * demás se apagan cuando hay una enfocada. Sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { haloCanvas, ringCanvas } from './world-sky-tex.ts';
import { BODY_R0, BODY_R1, LAMP_Y, ROCK_H, TOP_H, towerKit } from './world-tower-kit.ts';
import { glyphCanvas, hex, lighthouseCanvas, plankCanvas, rand, toTex } from './world-tex.ts';

/** Largo de cuerpo que cubre una repetición de franjas. */
const BAND_PERIOD = 0.9;
/** Ventanas del cuerpo: fracción de altura y ángulo. */
const WINDOWS: readonly (readonly [number, number])[] = [[0.28, 0.35], [0.52, -0.7], [0.76, 0.2]];
const FLAMES: readonly (readonly [number, number, number])[] = [[0.2, 0.0, 0.2], [-0.18, 0.02, 0.1], [0.04, 0.0, -0.22]];
const WARM = 0xffd978;

const smooth = (cur: number, target: number, k: number): number => cur + (target - cur) * k;

/**
 * Viste la torre de una sesión como faro animado.
 *
 * @param args grupo de la torre, piezas, materiales y paleta.
 * @returns piel actualizable por fotograma.
 */
export function createVerbosTowerSkin(args: TowerSkinArgs): TowerSkin | null {
  const { THREE, own, pal, group, segs, cap } = args;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const kit = towerKit(THREE);
  for (const s of segs) s.visible = false;
  cap.visible = false;

  const tex = (cv: HTMLCanvasElement, o: { repeat?: boolean; nearest?: boolean } = {}): ThreeNs.CanvasTexture => own(toTex(THREE, cv, o));
  const lit = (map: ThreeNs.Texture | null, vertex: boolean): ThreeNs.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ map, vertexColors: vertex }));
  const stoneMat = lit(null, true);
  const bodyTex = tex(lighthouseCanvas(), { repeat: true });
  const bodyMat = lit(bodyTex, false);
  const plankTex = tex(plankCanvas(), { repeat: true });
  plankTex.repeat.set(3, 3);
  const plankMat = lit(plankTex, false);
  const mats = [stoneMat, bodyMat, plankMat];
  const additive = (color: number, opacity: number, o: ThreeNs.MeshBasicMaterialParameters = {}): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...o,
  }));
  const glassMat = own(new THREE.MeshBasicMaterial({ color: pal.cap.idle, transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
  const beamMat = additive(pal.cap.idle, 0.3, { vertexColors: true });
  const flameMat = additive(0xff8a2a, 0.85);
  const windowMat = own(new THREE.MeshBasicMaterial({ color: WARM }));
  const glowMat = additive(pal.cap.idle, 0.2, { map: tex(haloCanvas()) });
  const foamMat = additive(0xd8ecff, 0.3, { map: tex(ringCanvas()) });
  const haloMat = own(new THREE.SpriteMaterial({ map: tex(haloCanvas()), color: pal.cap.idle, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  const glyphTex = {
    sandTop: tex(glyphCanvas('sandTop', hex(pal.cap.busy)), { nearest: true }),
    sandBottom: tex(glyphCanvas('sandBottom', hex(pal.cap.busy)), { nearest: true }),
    ask: tex(glyphCanvas('ask', hex(pal.cap.waiting)), { nearest: true }),
    skull: tex(glyphCanvas('skull', hex(pal.moodAccent.error)), { nearest: true }),
  };
  const glyphMat = own(new THREE.SpriteMaterial({ map: glyphTex.sandTop, transparent: true, depthWrite: false, fog: false }));

  const planks = new THREE.Mesh(kit.deck, plankMat);
  planks.position.y = 0.004;
  const foam = new THREE.Mesh(kit.ring, foamMat);
  foam.scale.set(2.6, 1, 2.6);
  foam.position.y = -ROCK_H + 0.012;
  const glow = new THREE.Mesh(kit.ring, glowMat);
  glow.scale.set(2.2, 1, 2.2);
  glow.position.y = 0.012;

  const pivot = new THREE.Group();
  pivot.rotation.y = (rand(group.position.x * 3.7 + group.position.z) - 0.5) * 0.7;
  const rocks = new THREE.Mesh(kit.rocks, stoneMat);
  const body = new THREE.Mesh(kit.body, bodyMat);
  body.position.y = ROCK_H;
  const crown = new THREE.Group();
  crown.add(new THREE.Mesh(kit.crown, stoneMat));
  const glass = new THREE.Mesh(kit.glass, glassMat);
  glass.position.y = LAMP_Y + 0.04;
  const beams = new THREE.Group();
  beams.position.y = LAMP_Y + 0.04;
  const beamA = new THREE.Mesh(kit.beam, beamMat);
  const beamB = new THREE.Mesh(kit.beam, beamMat);
  beamA.scale.y = 0.6;
  beamB.scale.y = 0.6;
  beamB.rotation.y = Math.PI;
  beams.add(beamA, beamB);
  const halo = new THREE.Sprite(haloMat);
  halo.position.y = LAMP_Y + 0.04;
  halo.scale.set(1.1, 1.1, 1);
  crown.add(glass, beams, halo);
  const flames = FLAMES.map(([x, y, z]) => {
    const f = new THREE.Mesh(kit.flame, flameMat);
    f.position.set(x, y + 0.14, z);
    f.visible = false;
    crown.add(f);
    return f;
  });
  const windows = WINDOWS.map(() => {
    const w = new THREE.Mesh(kit.window, windowMat);
    pivot.add(w);
    return w;
  });
  const glyph = new THREE.Sprite(glyphMat);
  glyph.scale.set(0.4, 0.4, 1);
  glyph.visible = false;
  glyph.renderOrder = 6;
  pivot.add(rocks, body, crown, glyph);
  group.add(planks, foam, glow, pivot);

  let angle = rand(group.position.x + 9) * 6.28;
  let lean = 0;
  let level = 0.5;
  let lastAccent = -1;
  return {
    update(p: TowerPulse): void {
      const idle = !p.working && !p.waiting && !p.broken;
      const motion = calm ? 0 : 1;
      const bodyH = Math.max(0.3, p.h - ROCK_H - TOP_H);
      body.scale.set(1, bodyH, 1);
      bodyTex.repeat.y = bodyH / BAND_PERIOD;
      crown.position.y = ROCK_H + bodyH;

      lean = smooth(lean, p.broken ? -0.075 : 0, 1 - Math.exp(-p.dt * 4));
      const shake = p.broken && !calm ? (rand(Math.floor(p.t * 16) + p.seed) - 0.5) * 0.012 : 0;
      pivot.rotation.z = lean + shake;

      let target = p.broken ? 0.9 : p.working ? 1 : p.waiting ? 0.85 : 0.5;
      if (!calm) {
        if (p.waiting) target *= 0.8 + 0.2 * Math.sin(p.t * 3 + p.seed);
        else if (p.broken) target *= rand(Math.floor(p.t * 11) + p.seed) > 0.3 ? 1 : 0.35;
        else if (p.working) target *= 0.9 + 0.1 * Math.sin(p.t * 9 + p.seed);
      }
      if (p.active) target *= 1.25;
      if (p.dim) target *= 0.4;
      level = smooth(level, target, 1 - Math.exp(-p.dt * 9));

      if (p.accent !== lastAccent) {
        lastAccent = p.accent;
        beamMat.color.setHex(p.accent);
        haloMat.color.setHex(p.accent);
        glowMat.color.setHex(p.accent);
      }
      glassMat.opacity = Math.min(1, 0.55 + level * 0.45);
      glassMat.color.setHex(p.accent).multiplyScalar(0.55 + level * 0.6);
      const turn = p.broken ? (rand(Math.floor(p.t * 5) + p.seed) - 0.3) * 4 : p.working ? 2.6 : p.waiting ? 0.45 : 0.7;
      angle += p.dt * turn * motion;
      beams.rotation.y = calm ? p.seed : angle;
      beamMat.opacity = (p.dim ? 0.1 : 0.34) * (p.working ? 1.2 : p.broken ? 0.7 : idle ? 0.7 : 1) * (p.waiting && !calm ? 0.6 + 0.4 * Math.sin(p.t * 3 + p.seed) : 1);
      haloMat.opacity = Math.min(0.85, 0.42 * level);
      halo.scale.setScalar(1.0 + (p.working && !calm ? 0.08 * Math.sin(p.t * 9) : 0));
      glowMat.opacity = 0.34 * level * (idle ? 0.6 : 1);

      WINDOWS.forEach(([f, a], i) => {
        const w = windows[i];
        const r = BODY_R0 + (BODY_R1 - BODY_R0) * f + 0.012;
        w.position.set(Math.sin(a) * r, ROCK_H + bodyH * f, Math.cos(a) * r);
        w.rotation.y = a;
        const on = p.broken ? rand(Math.floor(p.t * 13) + i * 7 + p.seed) > 0.45 : p.working ? Math.sin(p.t * 8 - i * 1.6) > -0.25 : !(idle && i === 2);
        w.visible = on || calm;
      });
      windowMat.color.setHex(p.broken ? 0xff7a4a : WARM).multiplyScalar(p.dim ? 0.35 : 1);

      for (let i = 0; i < flames.length; i += 1) {
        flames[i].visible = p.broken;
        if (p.broken) flames[i].scale.set(1, calm ? 1 : 0.7 + 0.5 * rand(Math.floor(p.t * 12) + i * 3), 1);
      }

      glyph.visible = !p.dim && (p.working || p.waiting || p.broken);
      if (glyph.visible) {
        const flip = Math.floor(p.t * 1.6) % 2 === 0;
        glyphMat.map = p.broken ? glyphTex.skull : p.waiting ? glyphTex.ask : flip || calm ? glyphTex.sandTop : glyphTex.sandBottom;
        glyph.position.set(0, ROCK_H + bodyH + TOP_H + 0.34 + (calm ? 0 : 0.035 * Math.sin(p.t * 2.6 + p.seed)), 0);
      }

      for (const m of mats) {
        m.color.setScalar(p.dim ? 0.45 : 1);
        m.emissive.setHex(p.active ? 0x2a2210 : 0x000000);
      }
      foamMat.opacity = (p.dim ? 0.12 : 0.3) * (calm ? 1 : 0.85 + 0.15 * Math.sin(p.t * 1.7 + p.seed));
    },
  };
}
