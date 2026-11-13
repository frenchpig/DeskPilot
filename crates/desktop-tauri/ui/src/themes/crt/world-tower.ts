/**
 * Piel animada de la torre CRT: el tubo muestra texto que desfila (rápido al trabajar, parado y con cursor al esperar,
 * ruido y salto horizontal en fallo), con viñeta, banda de refresco y brillo sobre el suelo. Añade bisel con mandos,
 * rejillas, antena, LEDs de actividad y cables traseros. Todo sigue a las piezas de `layoutCrtMonitor`, incluidos
 * los desplazamientos de fallo. Sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import type { TowerPulse } from '../unix/world-fsn.ts';
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { crtSharedGeos } from './world-build.ts';
import { CRT_SCREEN_W, mergeGeos } from './world-geo.ts';
import { bandTexture, glowTexture, rand, SCREEN_ROWS, screenTexture } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Alto de una línea de texto en unidades de mundo. */
const ROW_H = 0.085;

/** Altura del abombado del cristal en (vx, vy) normalizados (misma fórmula que `glassGeometry`). */
function bulge(vx: number, vy: number): number {
  const x = vx * 2;
  const y = vy * 2;
  return 0.05 * (1 - 0.25 * (x * x + y * y)) * (1 - Math.abs(x * y) * 0.2);
}

/** Cables traseros (alimentación y señal) que bajan del cuello al suelo. */
function cableGeometry(THREE: Three, seed: number): ThreeNs.BufferGeometry {
  const mk = (dx: number, r: number, reach: number): ThreeNs.BufferGeometry => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx * 0.3, 0.22, -0.2),
      new THREE.Vector3(dx * 0.5, 0.12, -0.42),
      new THREE.Vector3(dx, 0.035, -0.8),
      new THREE.Vector3(dx * 0.7 + (rand(seed) - 0.5) * 0.4, 0.03, -reach * 0.7),
      new THREE.Vector3(dx * 1.4, 0.03, -reach),
    ]);
    return new THREE.TubeGeometry(c, 18, r, 5);
  };
  return mergeGeos(THREE, [mk(0.22, 0.026, 1.5), mk(-0.18, 0.018, 1.25)]);
}

/**
 * Viste la torre de una sesión como monitor CRT animado.
 *
 * @param args grupo de la torre, piezas, materiales y paleta.
 * @returns piel actualizable por fotograma, o `null` si las geometrías compartidas no existen.
 */
export function createCrtTowerSkin(args: TowerSkinArgs): TowerSkin | null {
  const geos = crtSharedGeos();
  if (!geos) return null;
  const { THREE, own, pal, group, segs } = args;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const kit = geos.mainframe;

  const screenTex = own(screenTexture(THREE));
  const screenMat = own(new THREE.MeshBasicMaterial({ map: screenTex, color: pal.cap.idle }));
  segs[2].material = screenMat;
  const additive = (map: ThreeNs.Texture, opacity: number): ThreeNs.MeshBasicMaterial => own(new THREE.MeshBasicMaterial({
    map, color: pal.cap.idle, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const bandMat = additive(own(bandTexture(THREE)), 0.2);
  const glowMat = additive(own(glowTexture(THREE)), 0.2);
  const led1Mat = own(new THREE.MeshBasicMaterial({ color: pal.cap.ended }));
  const led2Mat = own(new THREE.MeshBasicMaterial({ color: pal.cap.busy }));
  const cursorMat = own(new THREE.MeshBasicMaterial({ color: pal.cap.busy }));

  const fC = new THREE.Group();
  const fS = new THREE.Group();
  const bottom = new THREE.Mesh(geos.bezelBottom, kit.darkMat);
  const top = new THREE.Mesh(geos.bezelTop, kit.darkMat);
  const led1 = new THREE.Mesh(geos.led, led1Mat);
  const led2 = new THREE.Mesh(geos.led, led2Mat);
  led1.scale.set(0.05, 0.05, 0.03);
  led2.scale.set(0.05, 0.05, 0.03);
  led1.position.set(0.355, 0.19, 0.49);
  led2.position.set(0.355, 0.07, 0.49);
  fC.add(bottom, top, led1, led2);

  const vign = new THREE.Mesh(geos.screen, kit.vignetteMat);
  const band = new THREE.Mesh(kit.glass, bandMat);
  const cursor = new THREE.Mesh(geos.led, cursorMat);
  vign.position.z = 0.004;
  cursor.scale.set(0.055, 0.085, 0.01);
  fS.add(vign, band, cursor);

  const glow = new THREE.Mesh(kit.glass, glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.scale.set(2.1, 1.7, 1);
  glow.position.set(0, 0.025, 1.15);
  const cables = new THREE.Mesh(own(cableGeometry(THREE, group.position.x * 3.1 + group.position.z)), kit.darkMat);
  group.add(fC, fS, glow, cables);

  let scroll = 0;
  let lastAccent = -1;
  return {
    update(p: TowerPulse): void {
      const idle = !p.working && !p.waiting && !p.broken;
      const bodyH = segs[1].scale.y;
      const screenH = segs[2].scale.y;
      const motion = calm ? 0 : 1;
      fC.position.copy(segs[1].position);
      fC.rotation.z = segs[1].rotation.z;
      bottom.position.y = -bodyH / 2;
      top.position.y = bodyH / 2;
      led1.position.y = -bodyH / 2 + 0.19;
      led2.position.y = -bodyH / 2 + 0.07;
      fS.position.copy(segs[2].position);
      fS.rotation.z = segs[2].rotation.z;
      vign.scale.set(CRT_SCREEN_W, screenH, 1);

      const rate = p.broken ? 0 : p.working ? 7 : p.waiting ? 0 : 0.8;
      scroll = (scroll + p.dt * rate * motion / SCREEN_ROWS) % 1;
      screenTex.repeat.y = screenH / ROW_H / SCREEN_ROWS;
      screenTex.offset.y = -scroll;
      const jitter = p.broken && !calm ? (rand(Math.floor(p.t * 18) + p.seed) - 0.5) * 0.1 : 0;
      screenTex.offset.x = jitter;

      let level = p.broken ? 0.9 : p.working ? 1 : p.waiting ? 0.8 : 0.55;
      if (!calm) {
        if (p.working) level *= 1 + 0.06 * Math.sin(p.t * 37 + p.seed);
        else if (p.waiting) level *= 0.88 + 0.12 * Math.sin(p.t * 2.4 + p.seed);
        else if (p.broken) level *= rand(Math.floor(p.t * 14) + p.seed) > 0.35 ? 1 : 0.45;
      }
      if (p.active) level *= 1.2;
      if (p.dim) level *= 0.4;
      if (p.accent !== lastAccent) {
        bandMat.color.setHex(p.accent);
        glowMat.color.setHex(p.accent);
        lastAccent = p.accent;
      }
      screenMat.color.setHex(p.accent).multiplyScalar(level);
      glowMat.opacity = 0.32 * level * (idle ? 0.6 : 1);

      const sweep = p.broken ? 0.9 : p.working ? 0.4 : p.waiting ? 0.2 : 0.1;
      const vy = calm ? 0.25 : ((p.t * sweep + p.seed * 0.37) % 1) - 0.5;
      band.scale.set(CRT_SCREEN_W, Math.min(0.5, screenH * 0.22), 1);
      band.position.set(0, vy * screenH, bulge(0, vy) + 0.006);
      bandMat.opacity = (p.dim ? 0.06 : 0.2) * (p.working || p.broken ? 1.5 : 1);

      const blinkRate = p.working ? 6 : p.waiting ? 1.2 : 0.5;
      cursor.visible = p.broken || calm || Math.sin(p.t * blinkRate * Math.PI * 2) > -0.2;
      cursor.position.set(-0.4 * CRT_SCREEN_W, -screenH / 2 + 0.1, bulge(-0.4, -0.5 + 0.1 / screenH) + 0.006);
      cursorMat.color.setHex(p.accent).multiplyScalar(p.dim ? 0.4 : 1);

      led1Mat.color.setHex(p.broken ? p.accent : pal.cap.ended).multiplyScalar(p.dim ? 0.3 : 1);
      const act = p.working ? rand(Math.floor(p.t * 12) + p.seed) > 0.4 : p.waiting ? Math.sin(p.t * 3) > 0 : p.broken;
      led2Mat.color.setHex(p.broken ? p.accent : p.waiting ? pal.cap.waiting : pal.cap.busy).multiplyScalar(act ? (p.dim ? 0.3 : 1) : 0.08);
    },
  };
}
