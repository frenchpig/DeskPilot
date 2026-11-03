/**
 * Reglas genéricas para CUALQUIER piel registrada (`themes/<id>/manifest.ts` + `detail.ts`): tokens planos, sin
 * recursos remotos, animaciones baratas y apagables, y un manifiesto y detalle completos. Las excepciones se declaran por id en las constantes
 * `*_EXCEPTIONS`; no se relaja nada en general.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readTokens } from './contrast.ts';
import { loadDetails } from './detail.svelte.ts';
import { SKIN_ORDER, THEMES } from './registry.ts';

const DETAILS = await loadDetails(SKIN_ORDER);

const THEMES_DIR = resolve(import.meta.dirname, '../../themes');
/** Tope de `manifest.ts` (eager, cuenta en el JS inicial): voz, textos y fondos van en `detail.ts`. */
const MANIFEST_MAX_BYTES = 1400;
const MOTION_CSS = resolve(import.meta.dirname, '../../styles/motion.css');

/** Propiedades que un `@keyframes` puede animar sin coste de layout ni paint. */
const KEYFRAME_ALLOWED = new Set(['transform', 'opacity']);
/** Propiedades que `@keyframes` conoce pero no animan. */
const KEYFRAME_NEUTRAL = new Set(['animation-timing-function']);
/**
 * `filter` pinta en cada fotograma: se tolera en pocos keyframes por piel (un halo, una aberración). Hoy
 * `motion/motion-lint.test.ts` es más estricto (solo `transform` y `opacity` en todo el árbol); este tope es la red
 * propia de las pieles por si esa guardia se relaja.
 */
const FILTER_KEYFRAMES_MAX = 2;
/** Un keyframe cuyo nombre contiene esto puede animar `d` (la forma de un path): solo como respaldo de navegadores sin soporte. */
const PATH_FALLBACK_NAME = /fallback/;

/** Archivos CSS que no se revisan por piel (id/archivo). Mismo criterio que `motion-lint`: el port oficial del Thinking Orb. */
const CSS_EXEMPT = new Set(['glass/thinking-orb.css']);
/** Dominios de espacio de nombres XML que no son recursos remotos (`xmlns` de SVG). */
const NAMESPACE_URLS = /^https?:\/\/www\.w3\.org\//;

/** Figuras que dos pieles clásicas comparten adrede (ASCII); cualquier otro `kind` repetido es un error. */
const SHARED_KIND_EXCEPTIONS = new Set(['owl', 'cassette']);
const VOICE_REQUIRED = ['brand', 'prompt', 'assistant', 'user', 'live', 'idle', 'waiting'] as const;

const stripCss = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripSource = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/(^|[^:\w"'`])\/\/.*$/gm, '$1');

/** Archivos de una carpeta de piel (sin pruebas ni imágenes), con su ruta relativa a la piel. */
function skinFiles(id: string, pattern: RegExp): { rel: string; path: string }[] {
  const dir = join(THEMES_DIR, id);
  return readdirSync(dir)
    .filter((f) => pattern.test(f) && !f.endsWith('.test.ts'))
    .map((f) => ({ rel: `${id}/${f}`, path: join(dir, f) }));
}

/** Cuerpo entre llaves a partir de la llave de apertura. */
function block(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

/** Cada `@keyframes` con su nombre y las propiedades que anima. */
export function keyframesOf(css: string): { name: string; props: string[] }[] {
  const out: { name: string; props: string[] }[] = [];
  for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    const body = block(css, (m.index ?? 0) + m[0].length - 1);
    const props = [...body.matchAll(/([\w-]+)\s*:\s*[^;{}]+(?=;|\s*\})/g)]
      .map((d) => d[1])
      .filter((p) => !p.startsWith('--') && !KEYFRAME_NEUTRAL.has(p));
    out.push({ name: m[1], props });
  }
  return out;
}

/**
 * Comprueba que un CSS de tokens sea plano: solo reglas `selector { --x: v; }`, opcionalmente dentro de `@layer`,
 * sin reglas anidadas ni `&` (lo parsea `readTokens`, que no entiende nesting).
 *
 * @param css contenido de `tokens.css`.
 * @returns descripción de cada violación; vacío si es plano.
 */
export function nestingProblems(css: string): string[] {
  const src = stripCss(css);
  const problems: string[] = [];
  if (/&/.test(src)) problems.push('usa `&` (CSS nesting)');
  const walk = (text: string, inLayer: boolean): void => {
    let from = 0;
    for (;;) {
      const open = text.indexOf('{', from);
      if (open < 0) return;
      const head = text.slice(from, open).replace(/^[^{}]*;/, '').trim();
      const body = block(text, open);
      if (/^@layer\b/.test(head) && !inLayer) walk(body, true);
      else if (head.startsWith('@')) problems.push(`at-rule no permitida: ${head}`);
      else if (body.includes('{')) problems.push(`regla anidada dentro de ${head}`);
      from = open + body.length + 2;
    }
  };
  walk(src, false);
  return problems;
}

/**
 * Referencias remotas de un fuente (CSS, TS o Svelte) sin comentarios.
 *
 * @param src texto del archivo.
 * @returns URLs `http(s)`, `//host` o `@import` remotos, salvo espacios de nombres XML.
 */
export function remoteRefs(src: string): string[] {
  const urls = [...src.matchAll(/https?:\/\/[^\s'"`)>]+/g)].map((m) => m[0]).filter((u) => !NAMESPACE_URLS.test(u));
  const protocolRelative = [...src.matchAll(/url\(\s*['"]?(\/\/[^\s'")]+)/g)].map((m) => m[1]);
  const imports = [...src.matchAll(/@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)/g)].map((m) => m[1]).filter((u) => /^(https?:)?\/\//.test(u));
  return [...urls, ...protocolRelative, ...imports];
}

describe('utilidades del lint de pieles (autotest)', () => {
  it('nestingProblems distingue lo plano de lo anidado', () => {
    expect(nestingProblems('@layer tokens { :root[data-skin="x"] { --a: 1; } }')).toEqual([]);
    expect(nestingProblems(':root { --a: 1; }')).toEqual([]);
    expect(nestingProblems(':root { --a: 1; .b { --c: 2; } }')).toHaveLength(1);
    expect(nestingProblems(':root { &:hover { --c: 2; } }').length).toBeGreaterThan(0);
    expect(nestingProblems('@media (x) { :root { --a: 1; } }')).toHaveLength(1);
  });

  it('remoteRefs atrapa lo remoto y deja pasar xmlns', () => {
    expect(remoteRefs('a{background:url(https://x.io/a.png)}')).toEqual(['https://x.io/a.png']);
    expect(remoteRefs('@import url("//cdn.x/f.css");')).toContain('//cdn.x/f.css');
    expect(remoteRefs('<svg xmlns="http://www.w3.org/2000/svg">')).toEqual([]);
    expect(remoteRefs("@import './local.css';")).toEqual([]);
  });

  it('keyframesOf lee las propiedades animadas', () => {
    expect(keyframesOf('@keyframes a { from { opacity: 0 } to { transform: none; filter: blur(2px) } }')[0]).toEqual({ name: 'a', props: ['opacity', 'transform', 'filter'] });
  });
});

describe('registro de pieles', () => {
  it('hay pieles y los ids y órdenes no se repiten', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(4);
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    expect(new Set(THEMES.map((t) => t.order)).size).toBe(THEMES.length);
  });

  it('los kinds de mascota son únicos entre pieles (salvo las figuras ASCII compartidas por las clásicas)', () => {
    const owners = new Map<string, string[]>();
    for (const t of THEMES) for (const m of t.mascots ?? []) owners.set(m.kind, [...(owners.get(m.kind) ?? []), t.id]);
    const repeated = [...owners].filter(([kind, ids]) => ids.length > 1 && !(SHARED_KIND_EXCEPTIONS.has(kind) && THEMES.filter((t) => ids.includes(t.id)).every((t) => t.family === 'clasica')));
    expect(repeated, 'kinds repetidos entre pieles').toEqual([]);
  });
});

for (const theme of THEMES) {
  describe(`piel ${theme.id}`, () => {
    const cssFiles = skinFiles(theme.id, /\.css$/).filter((f) => !CSS_EXEMPT.has(f.rel));
    const sourceFiles = skinFiles(theme.id, /\.(ts|svelte)$/);

    describe('manifiesto', () => {
      it('su id es el nombre de su carpeta y trae los campos básicos', () => {
        expect(readdirSync(THEMES_DIR)).toContain(theme.id);
        expect(['clasica', 'alma']).toContain(theme.family);
        expect(['dark', 'light']).toContain(theme.scheme);
        expect(theme.name.trim()).not.toBe('');
        expect(theme.tagline.trim()).not.toBe('');
        expect(theme.swatch).toHaveLength(3);
      });

      it('el manifiesto eager es mínimo: lo demás vive en detail.ts (carga lazy)', () => {
        expect(existsSync(join(THEMES_DIR, theme.id, 'detail.ts')), 'falta detail.ts').toBe(true);
        expect(statSync(join(THEMES_DIR, theme.id, 'manifest.ts')).size, 'manifest.ts pesa demasiado para ser eager').toBeLessThanOrEqual(MANIFEST_MAX_BYTES);
      });

      it('su detalle trae tipografías, RAM y un texto por mascota', () => {
        const d = DETAILS[theme.id];
        expect(d.fonts.length).toBeGreaterThan(0);
        expect(d.ramBudgetMiB).toBeGreaterThan(0);
        for (const m of theme.mascots) expect(d.mascotTexts[m.kind]?.trim(), `${m.kind}: texto`).toBeTruthy();
        expect(Object.keys(d.mascotTexts).sort()).toEqual(theme.mascots.map((m) => m.kind).sort());
      });

      it('ofrece al menos 3 mascotas, con la de por defecto entre ellas y kinds únicos en la piel', () => {
        const kinds = theme.mascots.map((m) => m.kind);
        expect(kinds.length).toBeGreaterThanOrEqual(3);
        expect(new Set(kinds).size).toBe(kinds.length);
        expect(kinds).toContain(theme.mascot);
        for (const m of theme.mascots) {
          expect(m.name.trim(), `${m.kind}: nombre`).not.toBe('');
          expect(typeof m.load, `${m.kind}: load`).toBe('function');
        }
      });

      it('su voz está completa', () => {
        for (const key of VOICE_REQUIRED) expect(DETAILS[theme.id].voice[key]?.trim(), `voice.${key}`).toBeTruthy();
      });

      it('una piel «alma» declara los fondos de su contraste', () => {
        if (theme.family !== 'alma') return;
        expect(DETAILS[theme.id].backdrops?.length ?? 0).toBeGreaterThan(0);
      });
    });

    describe('tokens.css', () => {
      const tokens = readFileSync(join(THEMES_DIR, theme.id, 'tokens.css'), 'utf8');

      it('es plano (sin nesting): lo lee contrast.ts', () => {
        expect(nestingProblems(tokens)).toEqual([]);
      });

      it('se limita a su propia piel y define tokens', () => {
        expect(readTokens(tokens).size).toBeGreaterThan(20);
        expect(tokens).toMatch(new RegExp(`\\[data-skin=['"]?${theme.id}['"]?\\]`));
      });
    });

    describe('sin recursos remotos', () => {
      for (const f of [...cssFiles, ...sourceFiles]) {
        it(f.rel, () => {
          const src = f.path.endsWith('.css') ? stripCss(readFileSync(f.path, 'utf8')) : stripSource(readFileSync(f.path, 'utf8'));
          expect(remoteRefs(src), `recursos remotos en ${f.rel}`).toEqual([]);
        });
      }
    });

    describe('descarga de estilos', () => {
      for (const f of sourceFiles) {
        it(`${f.rel}: no importa CSS suelto (loadSkin inyecta y quita skin/effects/mascot.css)`, () => {
          const src = readFileSync(f.path, 'utf8');
          expect(src, 'un `import "x.css"` no se puede deshacer en unloadSkin').not.toMatch(/import\s+['"][^'"]+\.css['"]/);
        });
      }
    });

    describe('animaciones', () => {
      const own = cssFiles.filter((f) => !f.rel.endsWith('/tokens.css'));

      for (const f of own) {
        it(`${f.rel}: los @keyframes solo animan transform y opacity (filter acotado, d solo de respaldo)`, () => {
          const frames = keyframesOf(stripCss(readFileSync(f.path, 'utf8')));
          const bad = frames.flatMap(({ name, props }) =>
            props
              .filter((p) => !KEYFRAME_ALLOWED.has(p) && p !== 'filter' && !(p === 'd' && PATH_FALLBACK_NAME.test(name)))
              .map((p) => `${name}: ${p}`),
          );
          expect(bad, 'propiedades de keyframes no permitidas').toEqual([]);
          expect(frames.filter((k) => k.props.includes('filter')).length, `keyframes con filter en ${f.rel}`).toBeLessThanOrEqual(FILTER_KEYFRAMES_MAX);
        });

        it(`${f.rel}: no desactiva el apagado global del movimiento`, () => {
          const css = stripCss(readFileSync(f.path, 'utf8'));
          expect(css).not.toMatch(/animation-(duration|delay|iteration-count)\s*:[^;}]*!important/);
        });
      }

      for (const f of sourceFiles) {
        it(`${f.rel}: sin animación SMIL y los temporizadores consultan el movimiento`, () => {
          const src = stripSource(readFileSync(f.path, 'utf8'));
          expect(src, 'SMIL no responde a data-motion=none').not.toMatch(/<(animate|animateTransform|animateMotion|set)\b/);
          if (/\.animate\(|requestAnimationFrame|setInterval/.test(src)) expect(src).toMatch(/motion/i);
        });
      }
    });
  });
}

describe('movimiento reducido', () => {
  it("motion.css apaga animaciones y transiciones de todo con [data-motion='none']", () => {
    const css = stripCss(readFileSync(MOTION_CSS, 'utf8'));
    const rule = /:root\[data-motion='none'\]\s*\*[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/animation-duration:\s*0s\s*!important/);
    expect(rule).toMatch(/transition-duration:\s*0s\s*!important/);
    expect(rule).toMatch(/animation-iteration-count:\s*1\s*!important/);
  });
});
