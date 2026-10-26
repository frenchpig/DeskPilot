/**
 * Piel Glass: contraste AA en el peor caso del fondo translúcido (degradado completo y Mica nativo claro u
 * oscuro), presupuesto de backdrop-filter y ayudantes de low-gpu.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor, readTokens, type Rgba } from '../../lib/theme/contrast.ts';
import { lowGpuMode, tooManyLongFrames, LONG_FRAME_LIMIT, LONG_FRAME_WINDOW_MS } from './effects.ts';

const dir = import.meta.dirname;
const read = (file: string): string => readFileSync(resolve(dir, file), 'utf8');
const tokens = readTokens(read('tokens.css'));
const skin = read('skin.css');
const AA = 4.5;
const TEXT = ['--fg', '--fg-muted', '--fg-subtle', '--accent-text', '--ok', '--warn', '--danger', '--info'] as const;

const color = (name: string): Rgba => parseColor(tokens.get(name) ?? (() => { throw new Error(`falta ${name}`); })());

/** Todas las paradas hexadecimales del degradado de fondo (el fallback del Mica). */
const GRADIENT_STOPS = [...new Set((tokens.get('--page-bg') ?? '').match(/#[0-9a-f]{6}/gi) ?? [])];

/** Lámina más clara posible: degradado superior (0,075) bajo la capa de superficie más intensa (0,11). */
const PANE_TOP = { r: 255, g: 255, b: 255, a: 0.075 } satisfies Rgba;

function worstSurfaceOn(base: Rgba, tint?: Rgba): Rgba {
  const pane = over(PANE_TOP, tint ? over(tint, base) : base);
  return over(color('--surface-3'), pane);
}

describe('degradado del fallback sin Mica', () => {
  it('lee todas las paradas del degradado', () => {
    expect(GRADIENT_STOPS.length).toBeGreaterThanOrEqual(4);
  });

  for (const stop of GRADIENT_STOPS) {
    for (const text of TEXT) {
      it(`${text} sobre superficie-3 en lámina sobre ${stop} >= ${AA}`, () => {
        expect(contrast(color(text), worstSurfaceOn(parseColor(stop)))).toBeGreaterThanOrEqual(AA);
      });
    }
  }

  it('el texto neutro de la barra de estado se lee sobre el degradado sin lámina', () => {
    for (const stop of GRADIENT_STOPS) {
      for (const text of ['--fg', '--fg-muted']) expect(contrast(color(text), parseColor(stop))).toBeGreaterThanOrEqual(AA);
    }
  });
});

describe('Mica nativo (peor caso: Mica claro y oscuro del sistema)', () => {
  const dark = parseColor(tokens.get('--native-tint') ?? '');
  const light = parseColor(tokens.get('--native-tint-light') ?? '');
  const MICAS: Record<string, [string, Rgba]> = {
    'claro #ffffff': ['#ffffff', light],
    'claro #f3f3f3': ['#f3f3f3', light],
    'oscuro #202020': ['#202020', dark],
    'azulado #3a4260': ['#3a4260', dark],
  };

  it('con tema claro del sistema se usa el tinte denso', () => {
    expect(skin).toMatch(/prefers-color-scheme:\s*light\)\s*\{\s*:root\[data-skin='glass'\]\[data-window-fx='native'\]\s*\{\s*--native-tint:\s*var\(--native-tint-light\)/);
  });

  for (const [name, [hex, tint]] of Object.entries(MICAS)) {
    for (const text of TEXT) {
      it(`${text} sobre lámina con tinte en Mica ${name} >= ${AA}`, () => {
        expect(contrast(color(text), worstSurfaceOn(parseColor(hex), tint))).toBeGreaterThanOrEqual(AA);
      });
    }
    it(`la barra de estado (tinte nativo) se lee en Mica ${name}`, () => {
      expect(contrast(color('--fg-muted'), over(tint, parseColor(hex)))).toBeGreaterThanOrEqual(AA);
    });
  }
});

describe('presupuesto de GPU del CSS', () => {
  const blurRules = skin.split('}').filter((rule) => /backdrop-filter\s*:\s*blur/.test(rule));

  it('solo desenfoca popovers y modales', () => {
    expect(blurRules.length).toBeGreaterThan(0);
    for (const rule of blurRules) {
      const selector = rule.slice(0, rule.indexOf('{'));
      expect(selector).toMatch(/\.palette/);
      expect(selector).not.toMatch(/\.pane|body|\.shell|\.tree/);
    }
  });

  it('el radio de desenfoque no supera 32 px', () => {
    for (const m of skin.matchAll(/blur\((\d+)px\)/g)) expect(Number(m[1])).toBeLessThanOrEqual(32);
  });

  it('no se declara ningún will-change', () => {
    expect(skin).not.toMatch(/will-change/);
    expect(read('effects.css')).not.toMatch(/will-change/);
  });

  it('low-gpu apaga el desenfoque y el ruido', () => {
    expect(skin).toMatch(/\[data-low-gpu='true'\][^{]*\{[^}]*backdrop-filter:\s*none/);
    expect(read('effects.css')).toMatch(/data-low-gpu='true'\][^{]*fx-glass-noise[^{]*\{\s*display:\s*none/);
  });
});

describe('ayudantes de low-gpu', () => {
  it('lee ?lowgpu: 1 fuerza, 0 desactiva la vigilancia, sin valor es automático', () => {
    expect(lowGpuMode('?lowgpu=1')).toBe('on');
    expect(lowGpuMode('?skin=glass&lowgpu=1')).toBe('on');
    expect(lowGpuMode('?lowgpu=0')).toBe('off');
    expect(lowGpuMode('')).toBe('auto');
    expect(lowGpuMode('?lowgpu=x')).toBe('auto');
  });

  it('degrada con cuadros largos recientes, no con los antiguos', () => {
    const now = 100_000;
    const fresh = Array.from({ length: LONG_FRAME_LIMIT }, (_, i) => now - i * 100);
    expect(tooManyLongFrames(fresh, now)).toBe(true);
    expect(tooManyLongFrames(fresh.slice(1), now)).toBe(false);
    expect(tooManyLongFrames(fresh.map((t) => t - LONG_FRAME_WINDOW_MS - 1), now)).toBe(false);
    expect(tooManyLongFrames([], now)).toBe(false);
  });
});
