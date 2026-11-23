/**
 * Puente de atributos del revamp (R1): cada valor de `[data-role=…]` y `[data-region=…]` que usa el CSS real del piloto
 * (`prototypes/crt-revamp/*.css`) debe emitirlo algún `.svelte`. Así, quitar o renombrar el atributo de un componente
 * rompe aquí y no en silencio en la piel. Lo que la app no tiene va en `EXCEPTIONS`, con su motivo.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '../..');
const PILOT = resolve(SRC, '../../../../prototypes/crt-revamp');
const ATTRS = ['role', 'region'] as const;

/**
 * Valores que el piloto estiliza y la app no tiene (o no puede emitir sin cambiar su comportamiento). Vaciar, no ampliar:
 * una entrada que deja de ser huérfana hace fallar la prueba para que se borre de aquí.
 */
const EXCEPTIONS: readonly string[] = [
  // Lista de ficheros con nombre y descripción (inspector del prototipo): la app no tiene ese componente.
  'role=filerow',
  // Lista clave-valor `<dl>`: el único `<dl>` de la app es la revisión de QuestionSheet, que ya lleva `data-role="review"`.
  'role=kv',
  // Tira de pestañas recientes del prototipo: la app lista sus sesiones en `Tabs` y no tiene una segunda tira.
  'role=recent',
  // Barra «← Misiones» + selector de panel: en la app el botón de volver vive en la cabecera (`viewhead`) y el selector es `seg`.
  'role=subbar',
];

/**
 * Lista recursivamente los archivos de `dir` con la extensión dada.
 *
 * @param dir carpeta raíz.
 * @param ext extensión con punto.
 * @returns rutas absolutas.
 */
function filesWith(dir: string, ext: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return filesWith(path, ext);
    return e.name.endsWith(ext) ? [path] : [];
  });
}

/**
 * Valores `role=x` / `region=x` que cita el CSS del piloto en sus selectores de atributo.
 *
 * @returns conjunto de pares `atributo=valor`.
 */
function pilotValues(): Set<string> {
  const out = new Set<string>();
  for (const file of filesWith(PILOT, '.css')) {
    const css = readFileSync(file, 'utf8');
    for (const m of css.matchAll(/\[data-(role|region)(?:[~|^$*]?=)['"]?([\w-]+)['"]?\]/g)) out.add(`${m[1]}=${m[2]}`);
  }
  return out;
}

/**
 * Texto de las plantillas Svelte (sin sus bloques `<style>`) junto, para buscar los atributos emitidos.
 *
 * @returns el marcado de todos los componentes.
 */
function markup(): string {
  return filesWith(SRC, '.svelte').map((f) => readFileSync(f, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '')).join('\n');
}

/**
 * Indica si algún componente emite `data-<attr>` con ese valor: literal, o dentro de una expresión `{… 'valor' …}`.
 *
 * @param text marcado de los componentes.
 * @param attr `role` o `region`.
 * @param value valor buscado.
 * @returns `true` si se emite.
 */
function emits(text: string, attr: (typeof ATTRS)[number], value: string): boolean {
  const literal = new RegExp(`data-${attr}=["']${value}["']`);
  const dynamic = new RegExp(`data-${attr}=\\{[^}]*['"\`]${value}['"\`]`);
  return literal.test(text) || dynamic.test(text);
}

describe('puente de atributos del revamp', () => {
  const text = markup();
  const values = [...pilotValues()].sort();

  it('el piloto usa roles y regiones (la extracción funciona)', () => {
    expect(values.length).toBeGreaterThan(20);
  });

  it('cada rol y región del piloto lo emite algún componente', () => {
    const missing = values.filter((v) => {
      const [attr, value] = v.split('=') as [(typeof ATTRS)[number], string];
      return !EXCEPTIONS.includes(v) && !emits(text, attr, value);
    });
    expect(missing).toEqual([]);
  });

  it('las excepciones siguen siendo huérfanas', () => {
    const stale = EXCEPTIONS.filter((v) => {
      const [attr, value] = v.split('=') as [(typeof ATTRS)[number], string];
      return emits(text, attr, value);
    });
    expect(stale).toEqual([]);
  });
});
