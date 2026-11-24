/**
 * Piedra pulida procedural: ruido de valor periódico en varias octavas más vetas finas, generada una vez como baldosa sin
 * costuras y publicada como variables CSS (data URL) en la raíz mientras la piel está activa.
 */

/** Variables que publica `installStone`; `removeStone` las retira. */
export const STONE_VARS = ['--stone', '--stone-deep', '--stone-lift'] as const;

/** Tinta de cada baldosa: luminosidad base (0..255), tinte frío RGB, semilla y lado en píxeles. */
export const SLABS: Readonly<Record<(typeof STONE_VARS)[number], { l: number; tint: readonly [number, number, number]; seed: number; size: number }>> = {
  '--stone': { l: 30, tint: [1, 1, 1.07], seed: 3, size: 256 },
  '--stone-deep': { l: 15, tint: [0.95, 0.98, 1.1], seed: 7, size: 192 },
  '--stone-lift': { l: 46, tint: [1, 1.02, 1.1], seed: 11, size: 192 },
};

/**
 * Hash determinista en [0, 1) de una celda y una semilla.
 *
 * @param x columna de la celda.
 * @param y fila de la celda.
 * @param s semilla de la baldosa.
 * @returns valor pseudoaleatorio estable.
 */
export function hash(x: number, y: number, s: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

const wrap = (n: number, p: number): number => ((n % p) + p) % p;

/**
 * Ruido de valor suave con periodo entero `p` en ambos ejes (la baldosa no tiene costuras).
 *
 * @param x coordenada x en celdas.
 * @param y coordenada y en celdas.
 * @param s semilla.
 * @param p periodo entero.
 * @returns ruido en [0, 1].
 */
export function vnoise(x: number, y: number, s: number, p: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(wrap(ix, p), wrap(iy, p), s);
  const b = hash(wrap(ix + 1, p), wrap(iy, p), s);
  const c = hash(wrap(ix, p), wrap(iy + 1, p), s);
  const d = hash(wrap(ix + 1, p), wrap(iy + 1, p), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Luminosidad (sin tinte) de un píxel de la baldosa: ruido en tres octavas, vetas finas y grano.
 *
 * @param x columna del píxel.
 * @param y fila del píxel.
 * @param size lado de la baldosa.
 * @param l luminosidad base.
 * @param seed semilla.
 * @returns valor de luminosidad (aprox. 0..255).
 */
export function stoneValue(x: number, y: number, size: number, l: number, seed: number): number {
  const fx = (x / size) * 4;
  const fy = (y / size) * 4;
  const fbm = vnoise(fx, fy, seed, 4) * 0.5 + vnoise(fx * 2, fy * 2, seed + 1, 8) * 0.3 + vnoise(fx * 4, fy * 4, seed + 2, 16) * 0.2;
  const vein = Math.pow(1 - Math.abs(vnoise(fx, fy, seed + 5, 4) * 2 - 1), 22) * 0.45;
  const grain = (hash(x, y, seed) - 0.5) * 0.045;
  return l * (0.86 + fbm * 0.28 + grain) + vein * 30;
}

/**
 * Genera una baldosa de piedra como data URL PNG.
 *
 * @param spec parámetros de la baldosa (`SLABS`).
 * @returns `url(data:...)` listo para una variable CSS, o `null` si no hay canvas 2D.
 */
function slab(spec: (typeof SLABS)[(typeof STONE_VARS)[number]]): string | null {
  const cv = document.createElement('canvas');
  cv.width = cv.height = spec.size;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(spec.size, spec.size);
  for (let y = 0; y < spec.size; y++) {
    for (let x = 0; x < spec.size; x++) {
      const v = stoneValue(x, y, spec.size, spec.l, spec.seed);
      const i = (y * spec.size + x) * 4;
      img.data[i] = v * spec.tint[0];
      img.data[i + 1] = v * spec.tint[1];
      img.data[i + 2] = v * spec.tint[2];
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return `url(${cv.toDataURL('image/png')})`;
}

/**
 * Publica `--stone` (paneles), `--stone-deep` (campos hundidos) y `--stone-lift` (botones) en la raíz.
 * Sin canvas 2D (entornos sin gráficos) no publica nada y el CSS usa su color liso.
 *
 * @param root elemento raíz que recibe las variables.
 */
export function installStone(root: HTMLElement): void {
  for (const name of STONE_VARS) {
    const url = slab(SLABS[name]);
    if (url) root.style.setProperty(name, url);
  }
}

/**
 * Retira las variables de piedra de la raíz.
 *
 * @param root elemento raíz del que se quitan.
 */
export function removeStone(root: HTMLElement): void {
  for (const name of STONE_VARS) root.style.removeProperty(name);
}
