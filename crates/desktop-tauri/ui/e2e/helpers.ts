import type { Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const THEMES_DIR = resolve(import.meta.dirname, '../src/themes');

/**
 * Ids de las pieles de una familia, leídos de los manifiestos (Playwright no puede importar `import.meta.glob`).
 *
 * @param family familia del manifiesto (`clasica` | `alma`).
 * @returns los ids en el orden del ciclo (`order` creciente).
 * @throws Error si un manifiesto no declara `order`.
 */
export function skinsOfFamily(family: 'clasica' | 'alma'): string[] {
  return readdirSync(THEMES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .flatMap((e) => {
      let src: string;
      try {
        src = readFileSync(join(THEMES_DIR, e.name, 'manifest.ts'), 'utf8');
      } catch {
        return [];
      }
      if (!new RegExp(`\\bfamily:\\s*['"]${family}['"]`).test(src)) return [];
      const order = /\border:\s*(\d+)/.exec(src)?.[1];
      if (order === undefined) throw new Error(`${e.name}/manifest.ts no declara order`);
      return [{ id: e.name, order: Number(order) }];
    })
    .sort((a, b) => a.order - b.order)
    .map((s) => s.id);
}

/** Las pieles clásicas (crt, tui, glass, aero): las pruebas transversales las recorren; `themes.spec.ts` cubre todas. */
export const SKINS: readonly string[] = skinsOfFamily('clasica');
export const MOTIONS = ['full', 'subtle', 'none'] as const;
export const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

export type Skin = string;
export type Motion = (typeof MOTIONS)[number];

/**
 * Abre la maqueta con parámetros deterministas y espera a que esté lista y estable.
 *
 * @param page página de Playwright.
 * @param params parámetros de URL (`skin`, `motion`, `stream`, `view`, `q`, `palette`, `history`).
 */
export async function openApp(page: Page, params: Record<string, string> = {}): Promise<void> {
  const query = new URLSearchParams({ stream: 'frozen', ...params });
  await page.goto(`/?${query}`);
  await page.waitForSelector('html[data-ready="true"]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450);
}

/**
 * Abre la sesión cerrada «migración de medios». Las sesiones terminadas ya no cuelgan del árbol (se retiran al
 * cerrarlas): la única puerta a ellas es la vista Conversaciones.
 *
 * @param page página con la maqueta lista.
 */
export async function openClosedSession(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Conversaciones', exact: true }).click();
  await page.getByRole('button', { name: /migración de medios.*Cerrada/ }).click();
}
