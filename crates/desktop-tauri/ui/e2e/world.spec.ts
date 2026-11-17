import { expect, test, type Page } from '@playwright/test';
import { chromiumPath } from './browser.ts';

test.use({
  viewport: { width: 1440, height: 1000 },
  launchOptions: {
    executablePath: chromiumPath(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});

declare global {
  interface Window {
    __worldContexts: (WebGLRenderingContext | WebGL2RenderingContext)[];
  }
}

/**
 * Observa los contextos reales para probar que el mundo los libera al salir.
 * @param page página antes de navegar.
 * @param blocked simula un dispositivo sin WebGL.
 * @returns instalación de la sonda, sin cambiar el renderer de producción.
 */
async function trackContexts(page: Page, blocked = false): Promise<void> {
  await page.addInitScript((block) => {
    window.__worldContexts = [];
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (block && type.startsWith('webgl')) return null;
      const context = (original as (type: string, ...args: unknown[]) => RenderingContext | null).call(this, type, ...args);
      if (context && type.startsWith('webgl')) window.__worldContexts.push(context as WebGLRenderingContext);
      return context;
    } as typeof original;
  }, blocked);
}

test('mundo: torres, proyectos, chat real, borrador y vuelta al modo ligero', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await trackContexts(page);
  // Freecam: el chat completo enfocaría la torre activa al entrar y taparía las demás.
  await page.goto('/?skin=unix&motion=full&interface=world&stream=off&swarm=3&layout=freecam');
  await page.waitForSelector('html[data-ready="true"]');
  await expect(page.locator('.world')).toHaveAttribute('data-view', '3d', { timeout: 60000 });
  await expect(page.locator('.world canvas')).toHaveCount(1);
  await expect(page.locator('.fsn')).toHaveCount(0);
  await page.locator('.world [data-session-id="s3"]').click();
  await expect(page.locator('.tab[data-active="true"]')).toContainText('revisión del servicio');
  await expect(page.locator('.world')).toHaveAttribute('data-focused', 'true');
  await expect(page.locator('.world__mission')).toHaveAttribute('data-open', 'true');
  await expect(page.locator('.world__mission strong')).toContainText('revisión del servicio');
  await expect(page.getByRole('group', { name: 'Cámara del mundo' })).toBeVisible();
  await expect(page.locator('.shell')).toHaveAttribute('data-side', 'false');
  await expect(page.getByLabel('Mensaje para el agente')).toBeVisible();
  await expect(page.locator('.sbar')).not.toContainText('Contexto');
  await page.locator('.world__unfocus').click();
  await expect(page.locator('.world')).toHaveAttribute('data-focused', 'false');
  await page.locator('.world__sessions').getByRole('button', { name: 'Abrir chat revisión del servicio', exact: true }).click();
  await expect(page.locator('.world')).toHaveAttribute('data-focused', 'true');
  const input = page.getByLabel('Mensaje para el agente');
  await input.fill('Borrador entre mundos');
  await page.getByRole('combobox', { name: 'Proyecto del mundo' }).selectOption({ label: 'primeros-pueblos' });
  await expect(page.locator('.tab[data-active="true"]')).toContainText('bloque de directorio');
  await expect(input).toHaveValue('');
  await input.fill('Mensaje enviado desde el mundo');
  await input.press('Enter');
  await expect(page.locator('.vlist').getByText('Mensaje enviado desde el mundo', { exact: true }).first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Proyecto del mundo' }).selectOption({ label: 'agent-team-claude' });
  await page.locator('.world__sessions').getByRole('button', { name: 'Abrir chat revisión del servicio', exact: true }).click();
  await expect(input).toHaveValue('Borrador entre mundos');
  await page.screenshot({ path: testInfo.outputPath('mundo.png') });
  await page.getByRole('button', { name: 'Modo ligero', exact: true }).click();
  await expect(page.locator('.world')).toHaveCount(0);
  await expect(input).toHaveValue('Borrador entre mundos');
  await expect.poll(() => page.evaluate(() => window.__worldContexts[0]?.isContextLost())).toBe(true);
  await expect(page.getByRole('navigation', { name: 'Proyectos y sesiones' })).toBeVisible();
  await page.getByRole('button', { name: 'Modo Mundo', exact: true }).click();
  await expect(page.locator('.world')).toHaveAttribute('data-view', '3d', { timeout: 60000 });
  await expect(input).toHaveValue('Borrador entre mundos');
  await expect.poll(() => page.evaluate(() => window.__worldContexts.filter((context) => !context.isContextLost()).length)).toBe(1);
  expect(errors).toEqual([]);
});

test('chat completo enfoca la torre activa y Freecam la suelta', async ({ page }) => {
  test.setTimeout(240000);
  await page.goto('/?skin=unix&motion=full&interface=world&stream=off&layout=full');
  await page.waitForSelector('html[data-ready="true"]');
  await expect(page.locator('.world')).toHaveAttribute('data-view', '3d', { timeout: 60000 });
  await expect(page.locator('.world')).toHaveAttribute('data-layout', 'full');
  await expect(page.locator('.world')).toHaveAttribute('data-focused', 'true');
  await expect(page.getByLabel('Mensaje para el agente')).toBeVisible();
  await page.getByRole('button', { name: 'Freecam', exact: true }).click();
  await expect(page.locator('.world')).toHaveAttribute('data-layout', 'freecam');
});

test('sin WebGL se puede navegar, crear una sesión y salir del mundo', async ({ page }) => {
  await trackContexts(page, true);
  await page.goto('/?skin=unix&interface=world&motion=full&stream=off');
  await page.waitForSelector('html[data-ready="true"]');
  await expect(page.locator('.world')).toHaveAttribute('data-view', 'flat');
  await page.locator('.world__sessions').getByRole('button', { name: 'Abrir chat revisión del servicio', exact: true }).click();
  await expect(page.locator('.tab[data-active="true"]')).toContainText('revisión del servicio');
  await page.getByRole('button', { name: 'Nueva sesión', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Modo ligero', exact: true }).click();
  await expect(page.locator('.world')).toHaveCount(0);
});

test('preferencia persistida y movimiento reducido conservan navegación sin contexto 3D', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await trackContexts(page);
  await page.goto('/?stream=off');
  await page.waitForSelector('html[data-ready="true"]');
  await page.getByRole('button', { name: 'Modo Mundo', exact: true }).click();
  await expect(page.locator('.world')).toHaveAttribute('data-view', 'flat');
  await page.reload();
  await expect(page.locator('.world')).toHaveAttribute('data-view', 'flat');
  expect(await page.evaluate(() => window.__worldContexts.length)).toBe(0);
  await page.getByRole('button', { name: 'Modo ligero', exact: true }).click();
  await page.reload();
  await expect(page.locator('.world')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Modo Mundo', exact: true })).toBeVisible();
});

test('mundo vacío y móvil mantienen accesible la creación de proyectos y el modo ligero', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?skin=unix&interface=world&motion=none&stream=off&empty=1');
  await page.waitForSelector('html[data-ready="true"]');
  await expect(page.locator('.world')).toHaveAttribute('data-view', 'flat');
  await page.locator('.world').getByRole('button', { name: 'Proyectos', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Proyectos' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Modo ligero', exact: true }).click();
  await expect(page.locator('.world')).toHaveCount(0);
});
