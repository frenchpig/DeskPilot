/** Utilidades de contraste WCAG 2.x para validar los tokens de cada piel. */

export interface Rgba { r: number; g: number; b: number; a: number }

/**
 * Interpreta un color CSS simple (`#rgb`, `#rrggbb`, `rgb()` o `rgba()`).
 *
 * @param value texto del color.
 * @returns componentes 0..255 y alfa 0..1.
 * @throws Error si el formato no se reconoce.
 */
export function parseColor(value: string): Rgba {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (fn) return { r: +fn[1], g: +fn[2], b: +fn[3], a: fn[4] === undefined ? 1 : +fn[4] };
  throw new Error(`Color no soportado: ${value}`);
}

/**
 * Compone un color con alfa sobre una base opaca.
 *
 * @param top color superior.
 * @param base color opaco inferior.
 * @returns color opaco resultante.
 */
export function over(top: Rgba, base: Rgba): Rgba {
  const mix = (t: number, b: number) => Math.round(t * top.a + b * (1 - top.a));
  return { r: mix(top.r, base.r), g: mix(top.g, base.g), b: mix(top.b, base.b), a: 1 };
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Luminancia relativa de un color opaco. */
export function luminance(c: Rgba): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/**
 * Razón de contraste WCAG entre dos colores opacos.
 *
 * @param a primer color.
 * @param b segundo color.
 * @returns razón entre 1 y 21.
 */
export function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Extrae las variables `--nombre: valor;` de un bloque de tokens y resuelve `var()` simples.
 *
 * @param css contenido de un `tokens.css`.
 * @returns mapa nombre → valor resuelto.
 */
export function readTokens(css: string): Map<string, string> {
  const raw = new Map<string, string>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) raw.set(m[1], m[2].trim());
  const resolveVar = (v: string, depth = 0): string => {
    const m = /^var\((--[\w-]+)\)$/.exec(v);
    if (!m || depth > 8) return v;
    return resolveVar(raw.get(m[1]) ?? v, depth + 1);
  };
  return new Map([...raw].map(([k, v]) => [k, resolveVar(v)]));
}
