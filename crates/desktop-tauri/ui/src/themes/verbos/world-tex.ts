/**
 * Texturas procedurales del Mundo Verbos (lienzos 2D → `CanvasTexture`): madera de tablones, piedra, yeso, cuerda,
 * franjas de faro, bandera, vela, sprites de píxeles (reloj de arena, «?», calavera) y líneas de diálogo con contorno.
 * Los lienzos se cachean por clave: cada torre o cubierta crea su propia `CanvasTexture` (se libera con su árbol) pero
 * dibuja una sola vez. Deterministas: sin `Math.random`.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** `#rrggbb` de un color numérico. */
export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Lienzo 2D del tamaño dado. */
export function paint(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

const CACHE = new Map<string, HTMLCanvasElement>();

/** Dibuja una vez cada lienzo y lo reutiliza por clave. */
export function cached(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let cv = CACHE.get(key);
  if (!cv) {
    cv = make();
    CACHE.set(key, cv);
  }
  return cv;
}

/** Opciones de la textura. */
export interface TexOpts {
  /** Se repite en S y T. */
  repeat?: boolean;
  /** Píxeles duros (sin suavizar ni mipmaps): sprites y arte de píxel. */
  nearest?: boolean;
  /** Solo la ampliación en píxeles duros (conserva mipmaps al alejarse): suelos grandes. */
  crisp?: boolean;
}

/** Convierte un lienzo en textura sRGB. */
export function toTex(THREE: Three, cv: HTMLCanvasElement, o: TexOpts = {}): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (o.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (o.nearest) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
  } else if (o.crisp) {
    tex.magFilter = THREE.NearestFilter;
    tex.anisotropy = 8;
  }
  return tex;
}

/** Tablones horizontales de madera mojada con vetas, juntas oscuras y clavos (repetible, 4 tablones por tile). */
export function plankCanvas(): HTMLCanvasElement {
  return cached('planks', () => {
    const { cv, g } = paint(128, 128);
    const tones = ['#7a5232', '#6a4528', '#85593a', '#5e3d24'];
    for (let r = 0; r < 4; r += 1) {
      g.fillStyle = tones[r];
      g.fillRect(0, r * 32, 128, 32);
      for (let k = 0; k < 26; k += 1) {
        g.fillStyle = `rgba(${rand(r * 40 + k) > 0.5 ? '30,16,8' : '190,130,80'},${0.1 + rand(r + k * 3) * 0.14})`;
        g.fillRect(Math.floor(rand(r * 11 + k * 7) * 128), r * 32 + 2 + Math.floor(rand(r * 5 + k) * 28), 14 + Math.floor(rand(k + r * 9) * 50), 1);
      }
      g.fillStyle = 'rgba(14,6,2,0.85)';
      g.fillRect(0, r * 32 + 30, 128, 2);
      const joint = Math.floor(rand(r + 5) * 100) + 10;
      g.fillRect(joint, r * 32, 2, 30);
      g.fillStyle = 'rgba(20,10,4,0.9)';
      for (const nx of [joint - 6, joint + 7]) g.fillRect(nx, r * 32 + 15, 2, 2);
    }
    return cv;
  });
}

/** Mampostería de piedra gris azulada con juntas (repetible). */
export function stoneCanvas(): HTMLCanvasElement {
  return cached('stone', () => {
    const { cv, g } = paint(128, 128);
    g.fillStyle = '#2c2a46';
    g.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 8; r += 1) {
      let x = (r % 2) * 10 - 10;
      while (x < 128) {
        const w = 24 + Math.floor(rand(r * 13 + x) * 20);
        const tone = 54 + Math.floor(rand(r * 7 + x * 3) * 30);
        g.fillStyle = `rgb(${tone},${tone + 2},${tone + 30})`;
        g.fillRect(x + 1, r * 16 + 1, w - 2, 14);
        g.fillStyle = 'rgba(255,255,255,0.1)';
        g.fillRect(x + 1, r * 16 + 1, w - 2, 2);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x + 1, r * 16 + 12, w - 2, 3);
        x += w;
      }
    }
    return cv;
  });
}

/** Yeso encalado amarillento con manchas de humedad (repetible). */
export function plasterCanvas(): HTMLCanvasElement {
  return cached('plaster', () => {
    const { cv, g } = paint(64, 64);
    g.fillStyle = '#cdbd92';
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 70; i += 1) {
      g.fillStyle = `rgba(${rand(i) > 0.5 ? '255,245,210' : '110,90,60'},${0.06 + rand(i + 3) * 0.1})`;
      g.fillRect(Math.floor(rand(i + 9) * 64), Math.floor(rand(i + 17) * 64), 2 + Math.floor(rand(i + 5) * 7), 2 + Math.floor(rand(i + 7) * 5));
    }
    return cv;
  });
}

/** Cuerda trenzada: diagonales claras y oscuras (u = vuelta del cilindro, v = largo; repetible). */
export function ropeCanvas(): HTMLCanvasElement {
  return cached('rope', () => {
    const { cv, g } = paint(16, 16);
    g.fillStyle = '#7a5a30';
    g.fillRect(0, 0, 16, 16);
    for (let i = -16; i < 32; i += 8) {
      g.strokeStyle = '#d7b36e';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(16, i + 16);
      g.stroke();
      g.strokeStyle = '#3e2a14';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, i + 4);
      g.lineTo(16, i + 20);
      g.stroke();
    }
    return cv;
  });
}

/** Franjas del faro: crema con juntas de sillar y rojo (v = altura; una repetición = una pareja de franjas). */
export function lighthouseCanvas(): HTMLCanvasElement {
  return cached('lighthouse', () => {
    const { cv, g } = paint(64, 64);
    g.fillStyle = '#efe6cf';
    g.fillRect(0, 0, 64, 32);
    g.fillStyle = '#d94a3c';
    g.fillRect(0, 32, 64, 32);
    for (let r = 0; r < 8; r += 1) {
      g.fillStyle = 'rgba(40,20,30,0.28)';
      g.fillRect(0, r * 8, 64, 1);
      for (let x = (r % 2) * 8; x < 64; x += 16) g.fillRect(x, r * 8, 1, 8);
    }
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(0, 0, 64, 2);
    g.fillRect(0, 32, 64, 2);
    return cv;
  });
}

/** Bandera pirata (calavera y tibias sobre negro) con borde desgarrado. */
export function flagCanvas(): HTMLCanvasElement {
  return cached('flag', () => {
    const { cv, g } = paint(48, 32);
    g.fillStyle = '#0b0b14';
    g.fillRect(0, 0, 48, 32);
    g.strokeStyle = '#f4f0e6';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(12, 6);
    g.lineTo(36, 26);
    g.moveTo(36, 6);
    g.lineTo(12, 26);
    g.stroke();
    g.fillStyle = '#f4f0e6';
    g.fillRect(17, 6, 14, 12);
    g.fillRect(19, 18, 10, 5);
    g.fillStyle = '#0b0b14';
    g.fillRect(19, 10, 4, 4);
    g.fillRect(25, 10, 4, 4);
    g.fillRect(23, 15, 2, 2);
    g.fillRect(21, 20, 1, 3);
    g.fillRect(24, 20, 1, 3);
    g.fillRect(27, 20, 1, 3);
    return cv;
  });
}

/** Lona de vela remendada (crema con parches y costuras horizontales). */
export function sailCanvas(): HTMLCanvasElement {
  return cached('sail', () => {
    const { cv, g } = paint(64, 64);
    g.fillStyle = '#e3d6b0';
    g.fillRect(0, 0, 64, 64);
    for (let r = 0; r < 6; r += 1) {
      g.fillStyle = 'rgba(90,70,40,0.35)';
      g.fillRect(0, r * 11 + 10, 64, 1);
    }
    g.fillStyle = '#b8a878';
    g.fillRect(8, 14, 14, 12);
    g.fillStyle = '#c9553f';
    g.fillRect(38, 34, 16, 14);
    g.strokeStyle = 'rgba(40,24,10,0.6)';
    g.strokeRect(8.5, 14.5, 13, 11);
    g.strokeRect(38.5, 34.5, 15, 13);
    g.fillStyle = 'rgba(80,60,30,0.2)';
    for (let i = 0; i < 40; i += 1) g.fillRect(Math.floor(rand(i) * 64), Math.floor(rand(i + 20) * 64), 3, 1);
    return cv;
  });
}

/** Cartel de taberna: tabla de madera con jarra de espuma pintada. */
export function signCanvas(): HTMLCanvasElement {
  return cached('sign', () => {
    const { cv, g } = paint(64, 48);
    g.fillStyle = '#4a2c18';
    g.fillRect(0, 0, 64, 48);
    g.fillStyle = '#6a4528';
    g.fillRect(3, 3, 58, 42);
    g.fillStyle = '#f7d23e';
    g.fillRect(22, 14, 18, 20);
    g.fillStyle = '#c98a1a';
    g.fillRect(22, 28, 18, 6);
    g.fillStyle = '#f4f0e6';
    g.fillRect(20, 10, 22, 6);
    g.fillRect(24, 7, 6, 4);
    g.fillRect(32, 8, 7, 4);
    g.fillStyle = '#f7d23e';
    g.fillRect(41, 18, 5, 3);
    g.fillRect(44, 18, 3, 12);
    g.fillRect(41, 28, 5, 3);
    g.fillStyle = '#15131f';
    g.fillRect(24, 18, 2, 2);
    return cv;
  });
}

/**
 * Sprite de píxeles con contorno negro a partir de una rejilla ASCII.
 *
 * @param rows filas (`.` = vacío; cada otra letra es una clave de `fills`).
 * @param fills color CSS por letra.
 * @param scale tamaño de cada celda en píxeles.
 * @returns lienzo con un píxel de margen para el contorno.
 */
export function spriteCanvas(rows: readonly string[], fills: Readonly<Record<string, string>>, scale: number): HTMLCanvasElement {
  const w = Math.max(...rows.map((r) => r.length));
  const { cv, g } = paint((w + 2) * scale, (rows.length + 2) * scale);
  const at = (x: number, y: number): string => rows[y]?.[x] ?? '.';
  g.fillStyle = '#000';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] === '.') continue;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1]]) {
        if (at(x + dx, y + dy) === '.') g.fillRect((x + 1 + dx) * scale, (y + 1 + dy) * scale, scale, scale);
      }
    }
  });
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] === '.') continue;
      g.fillStyle = fills[row[x]] ?? '#fff';
      g.fillRect((x + 1) * scale, (y + 1) * scale, scale, scale);
    }
  });
  return cv;
}

/** Sprites de estado sobre la torre: reloj de arena (dos fotogramas), «?» de espera y calavera de fallo. */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  sandTop: [
    '#########', '#sssssss#', '.#sssss#.', '..#sss#..', '...#s#...', '....#....', '...#.#...', '..#...#..', '.#.....#.', '#########',
  ],
  sandBottom: [
    '#########', '#.......#', '.#.....#.', '..#...#..', '...#.#...', '....#....', '...#s#...', '..#sss#..', '.#sssss#.', '#########',
  ],
  ask: ['..#####..', '.##sss##.', '##s...s##', '.....ss#.', '....ss#..', '...ss#...', '...s#....', '.........', '...s#....', '...ss....'],
  skull: [
    '..#######..', '.#sssssss#.', '#sssssssss#', '#ss..s..ss#', '#ss..s..ss#', '#sssssssss#', '.#ssssssss#', '..#s#s#s#..', '..#s#s#s#..', '...#####...',
  ],
};

/** Lienzo de un glifo de estado en el color dado (un solo tono + contorno blanco/negro). */
export function glyphCanvas(name: string, color: string): HTMLCanvasElement {
  return cached(`glyph:${name}:${color}`, () => spriteCanvas(GLYPHS[name], { '#': '#f7f5ec', s: color }, 6));
}

/**
 * Línea de diálogo con contorno negro, como el texto de personaje de la aventura.
 *
 * @param text frase.
 * @param color color CSS de la tinta.
 * @returns lienzo ajustado al texto.
 */
export function dialogueCanvas(text: string, color: string): HTMLCanvasElement {
  return cached(`say:${text}:${color}`, () => {
    const font = "28px 'Jersey 15', ui-monospace, monospace";
    const probe = paint(8, 8).g;
    probe.font = font;
    const w = Math.ceil(probe.measureText(text).width) + 16;
    const { cv, g } = paint(w, 44);
    g.font = font;
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 7;
    g.strokeStyle = '#000';
    g.strokeText(text, 8, 24);
    g.fillStyle = color;
    g.fillText(text, 8, 24);
    return cv;
  });
}
