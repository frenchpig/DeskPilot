import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseColor, readTokens } from './contrast.ts';
import { loadDetails } from './detail.svelte.ts';
import { SKIN_ORDER, THEMES } from './registry.ts';
import type { ThemeManifest } from './types.ts';

const DETAILS = await loadDetails(SKIN_ORDER);

const themesDir = resolve(import.meta.dirname, '../../themes');
const AA = 4.5;
const AA_NON_TEXT = 3;

/**
 * Fondos de las pieles clásicas, que aún no declaran `backdrops` en su `detail.ts` (paradas del degradado). Una piel
 * con `detail.backdrops` usa esos; una sin ellos y sin entrada aquí debe tener `--bg` opaco.
 */
const CLASSIC_BACKDROPS: Record<string, string[]> = {
  crt: ['#0d0900'],
  tui: ['#070b09'],
  glass: ['#f8fad7', '#d8d8ff', '#fffffc', '#f4f3ee', '#edefdd'],
  aero: ['#a9dcf5', '#d3eefb', '#e6f7ee', '#c5e8c0', '#ffffff'],
};

/** Superficies donde aparece texto, y el texto que puede aparecer sobre ellas. */
const SURFACES = ['--bg', '--surface-1', '--surface-2', '--surface-3', '--code-bg'] as const;
const TEXT = ['--fg', '--fg-muted', '--fg-subtle', '--accent-text', '--ok', '--warn', '--danger', '--info'] as const;

const NEUTRAL = new Set<string>(['--fg', '--fg-muted']);

/** Razón mínima del borde fuerte contra `--bg` cuando no es el mínimo de texto no textual. Excepciones por id: `glass` (cristal, sin exigencia) y `aero` (borde de vidrio). */
const LINE_STRONG_MIN: Record<string, number> = { glass: 0, aero: 1.5 };

/**
 * Fondos sobre los que se evalúa una piel.
 *
 * @param theme manifiesto de la piel.
 * @param tokens tokens resueltos de la piel.
 * @returns colores opacos de fondo: `detail.backdrops`, los de las clásicas o `--bg` si es opaco.
 * @throws Error si la piel no declara fondos y su `--bg` es translúcido.
 */
function backdropsOf(theme: ThemeManifest, tokens: Map<string, string>): string[] {
  const declared = DETAILS[theme.id]?.backdrops ?? CLASSIC_BACKDROPS[theme.id];
  if (declared?.length) return declared;
  const bg = tokens.get('--bg');
  if (bg && parseColor(bg).a === 1) return [bg];
  throw new Error(`${theme.id}: declara \`backdrops\` en su detail.ts (su --bg no es opaco)`);
}

function tokensOf(skin: string): Map<string, string> {
  return readTokens(readFileSync(resolve(themesDir, skin, 'tokens.css'), 'utf8'));
}

describe('utilidades de contraste', () => {
  it('blanco sobre negro es 21:1 y el mismo color es 1:1', () => {
    expect(contrast(parseColor('#fff'), parseColor('#000'))).toBeCloseTo(21, 0);
    expect(contrast(parseColor('#336699'), parseColor('#336699'))).toBeCloseTo(1, 5);
  });

  it('parsea rgba y compone sobre la base', () => {
    const c = over(parseColor('rgba(255, 255, 255, 0.5)'), parseColor('#000000'));
    expect(c.r).toBeGreaterThan(120);
    expect(c.r).toBeLessThan(135);
    expect(() => parseColor('hsl(1,2%,3%)')).toThrow(/no soportado/);
  });
});

for (const theme of THEMES) {
  const skin = theme.id;
  describe(`contraste AA de la piel ${skin}`, () => {
    const t = tokensOf(skin);
    const color = (name: string) => {
      const v = t.get(name);
      if (!v) throw new Error(`${skin}: falta ${name}`);
      return parseColor(v);
    };
    const bases = backdropsOf(theme, t).map((b) => parseColor(b));
    const translucent = color('--surface-1').a < 1;

    it('declara fondos opacos', () => {
      expect(bases.length).toBeGreaterThan(0);
      for (const b of bases) expect(b.a).toBe(1);
    });

    for (const base of bases) {
      for (const surface of SURFACES) {
        for (const text of TEXT) {
          // Sobre el fondo degradado solo se escribe texto neutro (barra de estado); el de color va dentro de superficies.
          if (surface === '--bg' && translucent && !NEUTRAL.has(text)) continue;
          it(`${text} sobre ${surface} (fondo ${base.r},${base.g},${base.b}) >= ${AA}`, () => {
            const panel = over(color('--surface-1'), base);
            const bg = surface === '--bg' ? base : surface === '--surface-1' ? panel : over(color(surface), panel);
            expect(contrast(color(text), bg)).toBeGreaterThanOrEqual(AA);
          });
        }
      }
    }

    it(`texto sobre acento y selección >= ${AA}`, () => {
      expect(contrast(color('--accent-fg'), color('--accent'))).toBeGreaterThanOrEqual(AA);
      expect(contrast(color('--sel-fg'), over(color('--sel-bg'), color('--bg')))).toBeGreaterThanOrEqual(AA);
    });

    const lineMin = LINE_STRONG_MIN[skin] ?? AA_NON_TEXT;
    it(`el borde fuerte se distingue del fondo (>= ${lineMin})`, () => {
      expect(contrast(color('--line-strong'), color('--bg'))).toBeGreaterThanOrEqual(lineMin);
    });
  });
}
