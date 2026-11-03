/**
 * Capturas de la puerta de la Fase 0: 4 pieles x 3 movimientos x 2 resoluciones,
 * más extras (pregunta, paleta, uso, apariencia) a 1280x800 con movimiento completo.
 *
 * Solo recorre las pieles clásicas a propósito: 12 pieles alma x 3 movimientos x 2 resoluciones añadirían ~90
 * capturas PNG (ignoradas por git, nada las compara) y las alma ya tienen captura, axe, ánimos y mascotas por piel
 * en `themes.spec.ts`, más axe de todas las vistas en `a11y.spec.ts`.
 */
import { expect, test } from '@playwright/test';
import { MOTIONS, SKINS, VIEWPORTS, openApp } from './helpers.ts';

const DIR = 'e2e/__screenshots__';

for (const skin of SKINS) {
  for (const motion of MOTIONS) {
    for (const vp of VIEWPORTS) {
      test(`captura ${skin} ${motion} ${vp.width}x${vp.height}`, async ({ page }) => {
        await page.setViewportSize(vp);
        await openApp(page, { skin, motion });
        const html = page.locator('html');
        await expect(html).toHaveAttribute('data-skin', skin);
        await expect(html).toHaveAttribute('data-motion', motion);
        await page.screenshot({ path: `${DIR}/${skin}-${motion}-${vp.width}x${vp.height}.png`, animations: 'disabled' });
      });
    }
  }

  const extras: [string, Record<string, string>][] = [
    ['pregunta', { q: '1' }],
    ['paleta', { palette: '1' }],
    ['uso', { view: 'usage' }],
    ['apariencia', { view: 'appearance' }],
  ];
  for (const [name, params] of extras) {
    test(`extra ${skin} ${name}`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS[0]);
      await openApp(page, { skin, motion: 'full', ...params });
      await page.screenshot({ path: `${DIR}/extras/${skin}-${name}-1280x800.png`, animations: 'disabled' });
    });
  }
}

test('los efectos de cada piel se montan solo con movimiento completo y foco', async ({ page }) => {
  await openApp(page, { skin: 'crt', motion: 'full' });
  await expect(page.locator('.fx-crt-scan')).toHaveCount(1);
  await expect(page.locator('.fx-crt-flicker')).toHaveAttribute('data-on', 'true');

  await openApp(page, { skin: 'crt', motion: 'subtle' });
  await expect(page.locator('.fx-crt-scan')).toHaveCount(1);
  await expect(page.locator('.fx-crt-flicker')).toHaveAttribute('data-on', 'false');

  await openApp(page, { skin: 'glass' });
  await expect(page.locator('.fx-glass-noise')).toHaveCount(1);
  await expect(page.locator('.fx-crt-scan')).toHaveCount(0);

  await openApp(page, { skin: 'aero', motion: 'full' });
  await expect(page.locator('.fx-aero-bubbles')).toHaveCount(1);

  await openApp(page, { skin: 'tui' });
  await expect(page.locator('[class^="fx-"]')).toHaveCount(0);
});
