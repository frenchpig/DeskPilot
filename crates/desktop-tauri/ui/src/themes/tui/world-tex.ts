/**
 * Texturas de canvas del Mundo TUI: ayudas de dibujo y las pantallas de una torre-panel (contenido que se desplaza,
 * barra de título, barra de estado, línea de órdenes). Todas son monocromas (blanco sobre negro): el color lo pone el
 * material, de modo que un mismo dibujo sirve al verde normal, al ámbar de espera y al rojo de fallo.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Columnas y filas del texto de contenido, y tamaño de celda en píxeles. */
export const COLS = 24;
export const ROWS = 40;
const CW = 10;
const CH = 16;
/** Alto de celda respecto a su ancho (en mundo): fija la proporción del texto. */
export const CELL_RATIO = CH / CW;
/** Filas de la barra de estado en su atlas: dos fotogramas de giro por estado. */
export const STATUS_STATES = 4;
export const STATUS_ROWS = STATUS_STATES * 2;

const CMDS = ['cargo test -q', 'git status -sb', 'npm run build', 'rg TODO src/', 'make -j8', 'ssh prod-01', 'htop', 'tail -f app.log'];
const CODE = [
  'fn run(cx: &Ctx) {', 'let n = cx.len();', 'for i in 0..n {', 'emit(i, &buf);', '}', 'impl Tower {', 'pub struct Cell {',
  'match st {', 'Ok(v) => v,', 'Err(e) => bail!(e),', 'use std::io;', 'if ready { go() }', 'let t = now();', 'return Ok(());',
];
const LOGS = ['[ OK ] mounted /dev', 'INFO  poll 12ms', 'INFO  seen 3 files', 'GET /api 200 4ms', '[ OK ] started svc', 'INFO  cache hit'];
const TITLES = ['zsh', 'nvim', 'cargo', 'htop', 'git', 'ssh', 'tmux', 'make'];
const PROMPTS = ['cargo test -p core', 'git diff --stat', 'npm run build', 'ssh prod-01 -t'];

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/**
 * Lienzo 2D del tamaño dado.
 *
 * @throws Error si el navegador no ofrece contexto 2D.
 */
export function paint(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

/** Convierte un lienzo en textura sRGB con píxeles nítidos; repetible si `repeat`. */
export function toTex(THREE: Three, cv: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Línea de texto y brillo (0–1) de la fila `r` de un contenido de terminal. */
function contentLine(seed: number, r: number): [string, number] {
  const k = rand(seed * 13.7 + r * 3.1);
  const pick = (n: number, o: number): number => Math.floor(rand(seed * 5.3 + r * 7.7 + o) * n);
  if (k < 0.14) return [`$ ${CMDS[pick(CMDS.length, 1)]}`, 1];
  if (k < 0.3) return [LOGS[pick(LOGS.length, 2)], 0.8];
  if (k < 0.37) return ['WARN  retry 2/5', 0.55];
  if (k < 0.48) {
    const n = pick(11, 3);
    return [`[${'#'.repeat(n)}${'.'.repeat(10 - n)}] ${n * 10}%`, 0.9];
  }
  if (k < 0.55) return [`${(pick(65535, 4) + 4096).toString(16)} ${(pick(65535, 5) + 4096).toString(16)} ff`, 0.4];
  return [`${' '.repeat(pick(3, 6) * 2)}${CODE[pick(CODE.length, 7)]}`, 0.5 + rand(r + seed) * 0.25];
}

/** Contenido de terminal de `ROWS` filas (repetible en vertical): órdenes, registros, código, barras y volcados. */
export function contentTexture(THREE: Three, seed: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(COLS * CW, ROWS * CH);
  g.fillStyle = '#060906';
  g.fillRect(0, 0, cv.width, cv.height);
  g.font = 'bold 13px monospace';
  g.textBaseline = 'middle';
  for (let r = 0; r < ROWS; r += 1) {
    const [text, a] = contentLine(seed, r);
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.fillText(text.slice(0, COLS), 2, r * CH + CH / 2 + 1);
  }
  return toTex(THREE, cv, true);
}

/** Barra de título en vídeo inverso: pestaña oscura con el nombre, pestañas apagadas y botones [_][#][x]. */
export function titleTexture(THREE: Three, seed: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(480, 48);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 480, 48);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 148, 48);
  g.font = 'bold 26px monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(` ${TITLES[Math.floor(rand(seed) * TITLES.length)]} `, 8, 26);
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillText('2:git 3:log', 162, 26);
  for (let i = 0; i < 3; i += 1) {
    g.fillStyle = '#000';
    g.fillRect(372 + i * 36, 10, 30, 28);
    g.fillStyle = '#fff';
    g.fillRect(376 + i * 36, 14, 22, 20);
    g.fillStyle = '#000';
    if (i === 0) g.fillRect(380, 26, 14, 4);
    else if (i === 1) g.strokeRect(412, 18, 14, 12);
    else g.fillText('x', 446, 26);
  }
  return toTex(THREE, cv);
}

/** Etiquetas y texto de las filas de la barra de estado: trabajando, esperando, fallo y reposo. */
const STATUS = [
  ['RUN', 'building ## 63%', 'Ln 24:08'],
  ['WAIT', 'allow? [y/n]', 'Ln 24:08'],
  ['ERR', 'exit status 101', 'Ln 24:08'],
  ['IDLE', ':q  no changes', 'utf-8'],
] as const;
const SPIN = ['|', '-'];

/** Atlas de la barra de estado: `STATUS_ROWS` filas (estado x 2 fotogramas de giro) en vídeo inverso. */
export function statusTexture(THREE: Three): ThreeNs.CanvasTexture {
  const rowH = 32;
  const { cv, g } = paint(520, rowH * STATUS_ROWS);
  g.font = 'bold 22px monospace';
  g.textBaseline = 'middle';
  for (let i = 0; i < STATUS_ROWS; i += 1) {
    const [tag, msg, pos] = STATUS[i >> 1];
    const y = i * rowH;
    g.fillStyle = '#fff';
    g.fillRect(0, y, 520, rowH);
    g.fillStyle = '#000';
    g.fillRect(0, y, 100, rowH);
    g.fillStyle = '#fff';
    g.fillText(` ${tag}`, 4, y + 17);
    g.fillStyle = '#000';
    g.fillText(`${msg} ${SPIN[i & 1]}`, 112, y + 17);
    g.fillText(pos, 400, y + 17);
  }
  return toTex(THREE, cv);
}

/** Línea de órdenes de una torre: `❯ orden` con fondo negro; se descubre de izquierda a derecha al «teclear». */
export function promptTexture(THREE: Three, seed: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(COLS * CW, CH);
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, CH);
  g.font = 'bold 13px monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(`> ${PROMPTS[Math.floor(rand(seed + 3) * PROMPTS.length)]}`, 2, CH / 2 + 1);
  const tex = toTex(THREE, cv);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Sprite de un glifo monoespaciado en blanco sobre transparente (el color lo pone el material). */
export function glyphTexture(THREE: Three, ch: string): ThreeNs.CanvasTexture {
  const { cv, g } = paint(32, 32);
  g.fillStyle = '#fff';
  g.font = 'bold 28px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(ch, 16, 17);
  return toTex(THREE, cv);
}
