/**
 * Con una acción pendiente (dock) el bloque del swarm sigue visible pero plegado y sin poder desplegarse; al
 * resolverla vuelve al estado guardado sin haberlo sobrescrito.
 */
import { expect, test, type Page } from '@playwright/test';
import { PANELS_FULL } from '../src/features/panels/fixtures.ts';
import { openApp } from './helpers.ts';

const FOLD_KEY = 'atc.swarm.open';

async function seed(page: Page, stored: string): Promise<void> {
  await page.addInitScript(({ panels, key, value }) => {
    localStorage.setItem(key, value);
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { panels: unknown; interactions: { kind: string }[] }> }) => {
        mock = m;
        const s1 = m.data.get('s1');
        if (!s1) return;
        s1.panels = panels;
        // Solo el permiso: la pregunta exige respuestas antes de poder cerrarse.
        s1.interactions = s1.interactions.filter((i) => i.kind === 'permission');
      },
    });
  }, { panels: PANELS_FULL, key: FOLD_KEY, value: stored });
}

test.describe('swarm con acción pendiente', () => {
  test('queda visible y plegado con el dock, y recupera su estado guardado al cerrarlo', async ({ page }) => {
    await seed(page, '1');
    await openApp(page, { skin: 'glass', motion: 'none' });
    const swarm = page.locator('.slive');
    const toggle = page.locator('.slive__toggle');
    await expect(page.locator('.chat__dock')).toBeVisible();
    await expect(swarm).toBeVisible();
    await expect(swarm).toHaveAttribute('data-open', 'false');
    await expect(toggle).toBeDisabled();
    await expect(page.locator('.act')).toBeHidden();

    await page.locator('.chat__dock .btn--primary').click();
    await expect(page.locator('.chat__dock')).toHaveCount(0);
    await expect(swarm).toHaveAttribute('data-open', 'true');
    expect(await page.evaluate((k) => localStorage.getItem(k), FOLD_KEY)).toBe('1');
  });
});
