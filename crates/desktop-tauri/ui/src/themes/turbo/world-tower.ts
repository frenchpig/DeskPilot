/**
 * Piel animada de la torre-ventana de Turbo: una cara con textura de píxeles (marco doble, título, código que se
 * desplaza, scrollbar, progreso, cursor) que sigue al cuerpo de la torre, y un diálogo «Compilando» con sombra dura que
 * aparece mientras trabaja o falla. Todo se repinta a pasos (8 por segundo) y solo con colores VGA.
 */
import type { TowerSkin, TowerSkinArgs } from '../unix/world-fx.ts';
import { TURBO_WIN_D, TURBO_WIN_W, turboBodyH } from './world-build.ts';
import { STEPS_PER_SEC, VGA, canvas, crisp } from './world-pix.ts';
import { WIN_PX_PER_UNIT, WIN_ROWS_MAX, WIN_W, drawCompileDialog, drawWindow, type WinState } from './world-window.ts';

const DIALOG_PX = { w: 44, h: 22 } as const;
const DIALOG_SIZE = { w: 0.9, h: 0.45 } as const;
const FACE_Z = TURBO_WIN_D / 2 + 0.003;

/**
 * Viste la torre de una sesión con la cara animada de una ventana de Turbo Vision.
 *
 * @param args grupo de la torre, piezas, materiales y registro de recursos.
 * @returns piel con `update` por fotograma.
 */
export function createTurboTowerSkin({ THREE, own, group, segs }: TowerSkinArgs): TowerSkin {
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const win = canvas(WIN_W, WIN_ROWS_MAX);
  const winTex = own(crisp(THREE, win.c));
  const dlg = canvas(DIALOG_PX.w, DIALOG_PX.h);
  const dlgTex = own(crisp(THREE, dlg.c));
  const plane = own(new THREE.PlaneGeometry(1, 1));
  const face = new THREE.Mesh(plane, own(new THREE.MeshBasicMaterial({ map: winTex, fog: false })));
  const dialog = new THREE.Mesh(plane, own(new THREE.MeshBasicMaterial({ map: dlgTex, fog: false })));
  const dialogShadow = new THREE.Mesh(plane, own(new THREE.MeshBasicMaterial({ color: VGA.black, fog: false })));
  dialog.scale.set(DIALOG_SIZE.w, DIALOG_SIZE.h, 1);
  dialogShadow.scale.copy(dialog.scale);
  face.visible = false;
  dialog.visible = false;
  dialogShadow.visible = false;
  group.add(face, dialogShadow, dialog);

  const state: WinState = { seed: 0, step: 0, rows: 0, working: false, waiting: false, broken: false, active: false, dim: false };
  let flags = -1;
  let dlgStep = -1;

  /** Repinta la cara si cambió el paso, las filas o el estado. */
  const paint = (rows: number, step: number, bits: number): void => {
    if (rows === state.rows && step === state.step && bits === flags) return;
    state.rows = rows;
    state.step = step;
    flags = bits;
    drawWindow(win.g, state);
    winTex.needsUpdate = true;
    winTex.repeat.set(1, rows / WIN_ROWS_MAX);
    winTex.offset.set(0, 1 - rows / WIN_ROWS_MAX);
  };

  return {
    update(p) {
      const body = segs[1];
      const bodyH = turboBodyH(p.h);
      const rows = Math.max(24, Math.min(WIN_ROWS_MAX, Math.round(bodyH * WIN_PX_PER_UNIT)));
      const rate = p.broken ? STEPS_PER_SEC / 2 : STEPS_PER_SEC;
      const step = calm ? 0 : Math.floor(p.t * rate + p.seed * 5);
      state.seed = p.seed;
      state.working = p.working;
      state.waiting = p.waiting;
      state.broken = p.broken;
      state.active = p.active;
      state.dim = p.dim;
      const bits = (p.working ? 1 : 0) + (p.waiting ? 2 : 0) + (p.broken ? 4 : 0) + (p.active ? 8 : 0) + (p.dim ? 16 : 0);
      paint(rows, step, bits);
      face.visible = true;
      face.scale.set(TURBO_WIN_W, bodyH, 1);
      face.position.set(body.position.x, body.position.y, body.position.z + FACE_Z);
      face.rotation.z = body.rotation.z;

      const showDialog = (p.working || p.broken) && !p.dim;
      dialog.visible = showDialog;
      dialogShadow.visible = showDialog;
      if (!showDialog) return;
      const dStep = Math.floor(step / 2);
      if (dStep !== dlgStep) {
        dlgStep = dStep;
        drawCompileDialog(dlg.g, dStep, p.broken);
        dlgTex.needsUpdate = true;
      }
      const dx = body.position.x + 0.38;
      const dy = body.position.y + bodyH * 0.1;
      dialog.position.set(dx, dy, 0.2);
      dialogShadow.position.set(dx + 0.07, dy - 0.07, 0.195);
    },
  };
}
