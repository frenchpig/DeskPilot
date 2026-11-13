/**
 * Texturas del shell raíz y de los marcos de proyecto del Mundo TUI: ventana de gestor de archivos a dos paneles
 * (estilo Midnight Commander), ventana tmux de proyecto, listados que se desplazan y el giro `| / - \`.
 * Monocromas (blanco sobre negro): el color lo pone el material.
 */
import type * as ThreeNs from 'three';
import { paint, toTex } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Dimensiones de la ventana del shell (mundo) y píxeles por unidad de su textura. */
export const WIN_W = 2.7;
export const WIN_H = 2.1;
const S = 288;
const WIN_PX_W = Math.round(WIN_W * S);
const WIN_PX_H = Math.round(WIN_H * S);
/** Rectángulos (px) de los listados de cada panel del shell y filas por listado. */
export const LIST_ROW = 18;
export const LIST_FILES = 32;
export const LIST_L = { x: 18, y: 92, w: 358, h: 376 };
export const LIST_R = { x: 402, y: 92, w: 358, h: 376 };
/** Marco de proyecto: proporciones y rectángulo del listado (px). */
export const PROJ_PX_W = 512;
export const PROJ_PX_H = 230;
export const PROJ_LIST = { x: 14, y: 36, w: 484, h: 160 };

const NAMES = ['src/', 'target/', 'docs/', 'crates/', 'tests/', 'main.rs', 'lib.rs', 'Cargo.toml', 'README.md', 'build.sh', 'notes.txt', 'config.toml', '.git/', 'ui/', 'sessions.json'];
const LOG_MSG = ['poll ok 12ms', 'session resumed', 'tool Bash start', 'tool Bash done', 'cache hit 94%', 'sync 3 files', 'retry 2/5 ...', 'idle 4s'];

/** Texto con fondo: rellena y escribe. */
function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, bg: string, fg: string, pad = 6): void {
  const w = g.measureText(text).width + pad * 2;
  g.fillStyle = bg;
  g.fillRect(x, y, w, 22);
  g.fillStyle = fg;
  g.fillText(text, x + pad, y + 12);
}

/** Borde doble de un panel (rectángulo exterior e interior). */
function doubleBox(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 2;
  g.strokeRect(x, y, w, h);
  g.strokeRect(x + 5, y + 5, w - 10, h - 10);
}

/** Ventana del shell: menú, dos paneles con cabecera y pie, línea de órdenes y barra de teclas F1–F10. */
export function windowTexture(THREE: Three): { tex: ThreeNs.CanvasTexture; cmdX: number } {
  const { cv, g } = paint(WIN_PX_W, WIN_PX_H);
  g.fillStyle = '#050805';
  g.fillRect(0, 0, WIN_PX_W, WIN_PX_H);
  g.font = 'bold 20px monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, WIN_PX_W, 40);
  g.fillStyle = '#000';
  g.fillText(' File   Command   Options   Right', 6, 21);
  g.fillText('SHELL :: agent-team', WIN_PX_W - 290, 21);
  const panes: Array<[number, string, string, string]> = [[12, ' /home/user/src ', '12G / 48G (24%)', 'UP--DIR'], [396, ' /var/log ', '3 files', 'UP--DIR']];
  for (const [x, title, foot, up] of panes) {
    doubleBox(g, x, 52, 370, 436);
    g.font = 'bold 16px monospace';
    label(g, title, x + 185 - g.measureText(title).width / 2 - 6, 43, '#050805', '#fff');
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText('Name', x + 14, 78);
    g.fillText('Size', x + 236, 78);
    g.fillText('Modify', x + 300, 78);
    g.fillRect(x + 12, 88, 346, 1);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(up, x + 14, 479);
    g.fillText(foot, x + 360 - g.measureText(foot).width - 4, 479);
  }
  g.font = 'bold 22px monospace';
  g.fillStyle = '#fff';
  const prompt = 'user@shell:~$ ';
  g.fillText(prompt, 8, 517);
  const cmdX = 8 + g.measureText(prompt).width;
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.font = '16px monospace';
  g.fillText('Hint: F9 abre el menu, Tab cambia de panel', 8, 553);
  const keys = ['Help', 'Menu', 'View', 'Edit', 'Copy', 'Move', 'Mkdir', 'Delete', 'Pull', 'Quit'];
  const kw = WIN_PX_W / 10;
  g.font = 'bold 18px monospace';
  keys.forEach((k, i) => {
    g.fillStyle = '#fff';
    g.fillRect(i * kw + 22, 568, kw - 24, 36);
    g.fillStyle = '#fff';
    g.fillText(String((i + 1) % 10 || 10), i * kw + 2, 586);
    g.fillStyle = '#000';
    g.fillText(k, i * kw + 26, 586);
  });
  return { tex: toTex(THREE, cv), cmdX };
}

/**
 * Listado repetible en vertical (`LIST_FILES` filas).
 *
 * @param kind `files` (nombre, tamaño, fecha) o `log` (hora, nivel, mensaje).
 * @param w ancho en píxeles.
 */
export function listTexture(THREE: Three, kind: 'files' | 'log', w: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(w, LIST_ROW * LIST_FILES);
  g.fillStyle = '#050805';
  g.fillRect(0, 0, w, cv.height);
  g.font = 'bold 14px monospace';
  g.textBaseline = 'middle';
  for (let r = 0; r < LIST_FILES; r += 1) {
    const k = (r * 7 + 3) % NAMES.length;
    const y = r * LIST_ROW + LIST_ROW / 2 + 1;
    if (kind === 'files') {
      const dir = NAMES[k].endsWith('/');
      g.fillStyle = `rgba(255,255,255,${dir ? 1 : 0.7})`;
      g.fillText(NAMES[k].padEnd(18), 8, y);
      g.fillText(dir ? '<DIR>' : `${(r * 37) % 90 + 1}.${r % 10}K`.padStart(5), 236, y);
      g.fillText(`Nov ${String(1 + (r * 5) % 28).padStart(2)}`, 292, y);
    } else {
      const warn = r % 7 === 3;
      g.fillStyle = `rgba(255,255,255,${warn ? 1 : 0.65})`;
      g.fillText(`${String(10 + (r % 13)).padStart(2, '0')}:${String((r * 7) % 60).padStart(2, '0')} ${warn ? 'WARN' : 'INFO'} ${LOG_MSG[r % LOG_MSG.length]}`, 6, y);
    }
  }
  return toTex(THREE, cv, true);
}

/** Atlas de giro de cuatro fotogramas (`| / - \`) en negro sobre transparente, para la barra de menú. */
export function spinnerTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(128, 32);
  g.fillStyle = '#000';
  g.font = 'bold 26px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ['|', '/', '-', '\\'].forEach((c, i) => g.fillText(c, i * 32 + 16, 17));
  return toTex(THREE, cv);
}

/** Ventana tmux de proyecto: pestañas arriba en vídeo inverso, borde doble y barra inferior. El listado va encima. */
export function projectTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(PROJ_PX_W, PROJ_PX_H);
  g.fillStyle = '#050805';
  g.fillRect(0, 0, PROJ_PX_W, PROJ_PX_H);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, PROJ_PX_W, 26);
  g.font = 'bold 17px monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#000';
  g.fillRect(0, 0, 112, 26);
  g.fillStyle = '#fff';
  g.fillText(' 1:main*', 4, 14);
  g.fillStyle = '#000';
  g.fillText(' 2:git  3:logs', 118, 14);
  g.fillText('12:04', PROJ_PX_W - 62, 14);
  doubleBox(g, 4, 30, PROJ_PX_W - 8, 168);
  g.fillStyle = '#fff';
  g.fillRect(0, 202, PROJ_PX_W, 28);
  g.fillStyle = '#000';
  g.fillText(' [proyecto]  3 sesiones  ^B d desacoplar', 4, 217);
  return toTex(THREE, cv);
}
