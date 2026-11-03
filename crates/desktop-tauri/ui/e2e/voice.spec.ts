/**
 * La voz de la piel (`voice.toolPrefix`, `moodLabels`, `ticker`, `decor`) llega a la app real: prefijo en las filas de
 * herramienta, etiqueta de ánimo en la cabecera, ticker en la barra de estado y título del agente en letras recortadas.
 * Una piel sin esos campos (glass) no añade nada. Capturas en `VOICE_SHOTS` si está definida (si no, en `test-results/`).
 */
import { expect, test } from '@playwright/test';
import { openApp } from './helpers.ts';

const SHOTS = process.env.VOICE_SHOTS;
const VIEWPORT = { width: 1280, height: 800 };

test.describe('voz de las pieles', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(VIEWPORT);
  });

  test('expediente: prefijo de tirada, etiqueta de ánimo y ticker', async ({ page }, testInfo) => {
    await openApp(page, { skin: 'expediente', motion: 'none' });
    const prefix = page.locator('.tool__prefix').first();
    await expect(prefix).toBeVisible();
    await expect(prefix).toHaveText(/^(Tirada|Éxito|Check fallido)$/);
    await expect(prefix).toHaveAttribute('aria-hidden', 'true');
    const mood = page.locator('[data-box="header"] .status__mood');
    await expect(mood).toHaveText('A la espera de tu palabra');
    await expect(mood).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('[data-box="header"] .status .sr-only')).toHaveText('Fumando, a la espera de tu palabra');
    await expect(page.locator('.sbar__ticker')).not.toHaveText('');
    // El estado neutral sigue disponible para lectores de pantalla.
    await expect(page.locator('.tool__line').first()).toHaveAttribute('aria-label', /en curso|listo|falló/);
    await prefix.scrollIntoViewIfNeeded();
    await page.screenshot({ path: SHOTS ? `${SHOTS}/voz-expediente.png` : testInfo.outputPath('voz-expediente.png'), animations: 'disabled' });
  });

  test('golpe: título del agente en letras recortadas con el texto completo en sr-only', async ({ page }, testInfo) => {
    await openApp(page, { skin: 'golpe', motion: 'none' });
    await expect(page.locator('.abar__rename .rn').first()).toBeVisible();
    await expect(page.locator('.abar__rename .sr-only')).not.toHaveText('');
    await expect(page.locator('.tool__prefix').first()).toBeVisible();
    await page.screenshot({ path: SHOTS ? `${SHOTS}/voz-golpe.png` : testInfo.outputPath('voz-golpe.png'), animations: 'disabled' });
  });

  test('glass (sin voz propia) no añade prefijo, etiqueta ni ticker', async ({ page }, testInfo) => {
    await openApp(page, { skin: 'glass', motion: 'none' });
    await expect(page.locator('.tool').first()).toBeVisible();
    await expect(page.locator('.tool__prefix')).toHaveCount(0);
    await expect(page.locator('.status__mood')).toHaveCount(0);
    await expect(page.locator('.sbar__ticker')).toHaveCount(0);
    await expect(page.locator('.abar__rename .rn')).toHaveCount(0);
    await page.screenshot({ path: SHOTS ? `${SHOTS}/voz-glass.png` : testInfo.outputPath('voz-glass.png'), animations: 'disabled' });
  });
});
