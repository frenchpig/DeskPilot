/**
 * Mascotas de la piel Aero: monitor CRT, pinza asistente y gota. Se eligen en Apariencia, se guardan, se cargan bajo
 * demanda y respetan el movimiento. Capturas de las 3 opciones en los 6 estados y las poses en
 * `e2e/__screenshots__/mascotas/aero-<opción>-*.png`.
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const DIR = 'e2e/__screenshots__/mascotas';
const OPTIONS = ['monitor', 'clip', 'drop'] as const;
const SELECTOR = { monitor: 'svg.cm', clip: 'svg.ca', drop: 'svg.am' } as const;
const STATES = ['idle', 'running', 'waiting', 'ok', 'error', 'killed'] as const;
const POSES = ['search', 'edit', 'shell', 'spawn', 'web', 'think'] as const;

/** Resuelve el permiso y cancela la pregunta que le sigue, para que quede solo la herramienta en curso. */
async function allow(page: Page): Promise<void> {
  const dock = page.locator('.chat__dock');
  await dock.getByRole('button', { name: /^Permitir/ }).first().click();
  await dock.getByRole('button', { name: /^Cancelar/ }).click();
  await expect(dock).toHaveCount(0);
}

test.describe('mascotas de Aero', () => {
  test.use({ deviceScaleFactor: 3 });

  for (const option of OPTIONS) {
    test(`${option}: seis estados y seis poses en Apariencia`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1500 });
      await openApp(page, { skin: 'aero', view: 'appearance', mascot: option, motion: 'none' });
      for (const state of STATES) await expect(page.locator(`[data-mascot-state="${state}"] ${SELECTOR[option]}`)).toHaveAttribute('data-state', state);
      for (const pose of POSES) await expect(page.locator(`[data-mascot-pose="${pose}"] ${SELECTOR[option]}`)).toHaveAttribute('data-pose', pose);
      for (const state of STATES) await page.locator(`[data-mascot-state="${state}"]`).screenshot({ path: `${DIR}/aero-${option}-${state}.png`, animations: 'disabled' });
      for (const pose of POSES) await page.locator(`[data-mascot-pose="${pose}"]`).screenshot({ path: `${DIR}/aero-${option}-pose-${pose}.png`, animations: 'disabled' });
      await page.locator('section[aria-labelledby="mascot-title"]').screenshot({ path: `${DIR}/aero-${option}-mascotas.png`, animations: 'disabled' });
    });

    test(`${option}: pie del árbol, chat y cabecera con la herramienta en curso`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openApp(page, { skin: 'aero', mascot: option, stream: 'off', motion: 'full' });
      await expect(page.locator(`.tree__foot ${SELECTOR[option]}`)).toHaveAttribute('data-state', 'waiting');
      await page.screenshot({ path: `${DIR}/aero-${option}-permiso-pendiente.png`, animations: 'disabled' });
      await allow(page);
      await expect(page.locator(`.work ${SELECTOR[option]}`)).toHaveAttribute('data-pose', 'shell');
      await expect(page.locator(`[data-box="header"] ${SELECTOR[option]}`)).toHaveAttribute('data-pose', 'shell');
      await page.screenshot({ path: `${DIR}/aero-${option}-chat-activo.png`, animations: 'disabled' });
    });
  }

  test('la figura elegida se guarda, sobrevive a una recarga y Cancelar vuelve a la anterior', async ({ page }) => {
    await page.goto('/?skin=aero&stream=off');
    await page.waitForSelector('html[data-ready="true"]');
    await expect(page.locator('.tree__foot svg.am')).toBeVisible();
    await page.keyboard.press('Alt+t');
    await page.locator('[data-mascot-option="monitor"]').click();
    await expect(page.locator('.tree__foot svg.cm')).toBeVisible();
    await expect(page.getByText('Sin guardar: mascota.')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.locator('.tree__foot svg.am')).toBeVisible();

    await page.locator('[data-mascot-option="clip"]').click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('atc.mascot') ?? '{}'))).toEqual({ aero: 'clip' });
    await page.reload();
    await page.waitForSelector('html[data-ready="true"]');
    await expect(page.locator('.tree__foot svg.ca')).toBeVisible();
  });

  test('solo se descarga la figura que se ve', async ({ page }) => {
    const chunks: string[] = [];
    page.on('request', (r) => { if (/Mascot-.*\.js/.test(r.url())) chunks.push(r.url().replace(/.*\//, '')); });
    await openApp(page, { skin: 'aero', mascot: 'clip', stream: 'off', motion: 'none' });
    await expect(page.locator('.tree__foot svg.ca')).toBeVisible();
    expect(chunks.some((c) => c.startsWith('ClipMascot'))).toBe(true);
    expect(chunks.some((c) => /^(MonitorMascot|AeroMascot|GlassMascot)/.test(c))).toBe(false);
  });

  test('otras pieles ofrecen su propio catálogo y ignoran una mascota ajena', async ({ page }) => {
    await openApp(page, { skin: 'glass', view: 'appearance', mascot: 'monitor', motion: 'none' });
    await expect(page.locator('[data-mascot-option]')).toHaveCount(3);
    await expect(page.locator('.tree__foot svg.gm')).toHaveAttribute('data-kind', 'orb');
  });

  for (const option of ['monitor', 'clip'] as const) {
    test(`${option}: se anima con movimiento completo y se queda quieta con sutil, ninguno o reducido por el sistema`, async ({ page }) => {
      await openApp(page, { skin: 'aero', mascot: option, stream: 'off', motion: 'full' });
      await expect(page.locator(`.tree__foot ${SELECTOR[option]}`)).toHaveAttribute('data-run', 'true');
      const running = await page.locator(`.tree__foot ${SELECTOR[option]}`).evaluate((el) => el.getAnimations({ subtree: true }).length);
      expect(running).toBeGreaterThan(0);
      for (const motion of ['subtle', 'none']) {
        await openApp(page, { skin: 'aero', mascot: option, stream: 'off', motion });
        await expect(page.locator(`.tree__foot ${SELECTOR[option]}`)).toHaveAttribute('data-run', 'false');
        expect(await page.locator(`.tree__foot ${SELECTOR[option]}`).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openApp(page, { skin: 'aero', mascot: option, stream: 'off', motion: 'full' });
      await expect(page.locator(`.tree__foot ${SELECTOR[option]}`)).toHaveAttribute('data-run', 'false');
    });
  }

  test('la pinza habla en español según el estado y la herramienta, sin tapar el pie del árbol', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { skin: 'aero', mascot: 'clip', stream: 'off', motion: 'none' });
    const bubble = page.locator('.tree__foot .ca__bubble');
    await expect(bubble).toHaveText('¿Te ayudo con el permiso?');
    await allow(page);
    await expect(bubble).toHaveText('Parece que quieres ejecutar un comando…');
    const foot = await page.locator('.tree__foot').boundingBox();
    const box = await bubble.boundingBox();
    const palette = await page.locator('.tree__palette').boundingBox();
    expect(foot && box && palette).toBeTruthy();
    if (!foot || !box || !palette) return;
    expect(box.x).toBeGreaterThanOrEqual(foot.x);
    expect(box.x + box.width).toBeLessThanOrEqual(foot.x + foot.width);
    expect(box.y + box.height).toBeLessThanOrEqual(palette.y);
    await expect(page.locator('.work .ca__bubble, [data-box="header"] .ca__bubble')).toHaveCount(0);
  });
});
