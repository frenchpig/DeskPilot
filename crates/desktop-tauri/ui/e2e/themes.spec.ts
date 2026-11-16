/**
 * Pruebas genéricas de cada piel registrada (`src/themes/<id>/manifest.ts`), sin nombrar ninguna: la lista y el
 * catálogo de mascotas salen de los manifiestos. Por piel: carga sin errores de consola, axe sin violaciones serias,
 * captura, los ánimos idle/running/error en la raíz y cada mascota en sus tres tamaños (md en el árbol, sm en la cabecera,
 * xs junto al trabajo del chat). Capturas en `test-results/` (`testInfo.outputPath`).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openApp } from './helpers.ts';

const THEMES_DIR = resolve(import.meta.dirname, '../src/themes');
const VIEWPORT = { width: 1280, height: 800 };

interface SkinInfo {
  id: string;
  mascots: string[];
}

/**
 * Pieles registradas y los `kind` de sus mascotas, leídos de los manifiestos (Playwright no puede importar `import.meta.glob`).
 *
 * @returns una entrada por carpeta con `manifest.ts`, en orden alfabético.
 * @throws Error si un manifiesto no declara ninguna mascota (`kind: '…'`).
 */
function registeredSkins(): SkinInfo[] {
  return readdirSync(THEMES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .flatMap((e) => {
      const file = join(THEMES_DIR, e.name, 'manifest.ts');
      let src: string;
      try {
        src = readFileSync(file, 'utf8');
      } catch {
        return [];
      }
      const mascots = [...src.matchAll(/\bkind:\s*['"]([\w-]+)['"]/g)].map((m) => m[1]);
      if (mascots.length === 0) throw new Error(`${e.name}/manifest.ts no declara mascotas`);
      return [{ id: e.name, mascots }];
    });
}

const SKINS = registeredSkins();

/** Registra los errores de consola y de página; devuelve la lista viva. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** Violaciones serias o críticas de axe (incluye contraste). */
async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

/** Resuelve el permiso pendiente y cancela la pregunta que le sigue: queda solo la herramienta en curso. */
async function allow(page: Page): Promise<void> {
  const dock = page.locator('.chat__dock');
  await dock.getByRole('button', { name: /^Permitir/ }).first().click();
  await dock.getByRole('button', { name: /^Descartar/ }).click();
  await expect(dock).toHaveCount(0);
}

/** La figura de la mascota dentro de `scope` (todas publican `data-state`, contrato de `FigureProps`). */
const figure = (page: Page, scope: string) => page.locator(`${scope} [data-state]`).first();

/** Comprueba que la figura exista, dibuje algo y publique el ánimo esperado. */
async function expectFigure(page: Page, scope: string, state: string): Promise<void> {
  const fig = figure(page, scope);
  await expect(fig, `${scope}: figura`).toHaveAttribute('data-state', state);
  const box = await fig.boundingBox();
  expect(box && box.width > 0 && box.height > 0, `${scope}: la figura tiene tamaño`).toBe(true);
}

for (const skin of SKINS) {
  test.describe(`piel ${skin.id}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(VIEWPORT);
    });

    test('carga sin errores de consola, sin violaciones serias de axe y deja captura', async ({ page }, testInfo) => {
      const errors = trackErrors(page);
      await openApp(page, { skin: skin.id, motion: 'none' });
      await expect(page.locator('html')).toHaveAttribute('data-skin', skin.id);
      expect(await serious(page), 'chat').toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`${skin.id}-chat.png`), animations: 'disabled' });
      await openApp(page, { skin: skin.id, motion: 'none', view: 'appearance' });
      expect(await serious(page), 'apariencia').toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`${skin.id}-apariencia.png`), animations: 'disabled' });
      expect(errors).toEqual([]);
    });

    test('el ánimo de la raíz recorre idle, running y error', async ({ page }, testInfo) => {
      const errors = trackErrors(page);
      const html = page.locator('html');

      await openApp(page, { skin: skin.id, empty: '1', motion: 'full' });
      await expect(html).toHaveAttribute('data-mood', 'idle');
      await page.screenshot({ path: testInfo.outputPath(`${skin.id}-idle.png`), animations: 'disabled' });

      await openApp(page, { skin: skin.id, stream: 'off', motion: 'full' });
      await expect(html).toHaveAttribute('data-mood', 'waiting');
      await allow(page);
      await expect(html).toHaveAttribute('data-mood', 'running');
      await page.screenshot({ path: testInfo.outputPath(`${skin.id}-running.png`), animations: 'disabled' });

      await page.evaluate(() => (window as unknown as { __mockIpc: { simulateOutage(ms: number): void } }).__mockIpc.simulateOutage(60_000));
      await expect(html).toHaveAttribute('data-mood', 'error');
      await page.screenshot({ path: testInfo.outputPath(`${skin.id}-error.png`), animations: 'disabled' });
      expect(errors).toEqual([]);
    });

    for (const kind of skin.mascots) {
      test(`mascota ${kind}: md en el árbol, sm en la cabecera y xs en el chat`, async ({ page }, testInfo) => {
        const errors = trackErrors(page);
        await openApp(page, { skin: skin.id, mascot: kind, stream: 'off', motion: 'full' });
        await expectFigure(page, '.tree__foot', 'waiting');
        await expectFigure(page, '[data-box="header"]', 'waiting');
        await allow(page);
        await expectFigure(page, '.tree__foot', 'running');
        await expectFigure(page, '[data-box="header"]', 'running');
        await expectFigure(page, '.work', 'running');
        await page.screenshot({ path: testInfo.outputPath(`${skin.id}-${kind}.png`), animations: 'disabled' });
        expect(errors).toEqual([]);
      });
    }
  });
}
