/**
 * Servicio antiguo y primer uso: sin las capacidades nuevas (`library_v1`, `models_v1`...) la app sigue siendo útil,
 * explica qué falta y nunca enseña errores de protocolo («falta mission_id», «unsupported»...).
 */
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp } from './helpers.ts';

const RAW = /falta mission_id|unsupported|método desconocido|protocol|invalid_request/i;

/** Texto visible de toda la página; ningún rechazo de protocolo debe aparecer en él. */
async function noRawErrors(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(RAW);
}

test.describe('servicio antiguo', () => {
  test('el aviso explica qué falta y qué hacer', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', legacy: '1' });
    const banner = page.locator('.conn');
    await expect(banner).toContainText('Servicio antiguo');
    await banner.getByText('Qué falta y qué hacer').click();
    await expect(banner).toContainText('Sin carpetas del servidor, GitHub, planes, documentos y uso');
    await expect(banner).toContainText('Actualiza el servicio cuando no haya misiones activas');
  });

  test('añadir carpeta a mano, crear una sesión y abrir el chat funcionan sin listado de carpetas', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', legacy: '1' });
    await page.getByRole('button', { name: 'Proyectos' }).click();
    await page.getByRole('button', { name: /Añadir carpeta/ }).click();
    const add = page.getByRole('dialog', { name: 'Añadir carpeta' });
    const input = add.getByRole('combobox', { name: 'Ruta de la carpeta' });
    await input.fill('~/vacio/nuevo-proyecto');
    await expect(add.locator('[data-manual]')).toContainText('escribe la ruta completa');
    await expect(add.getByRole('alert')).toHaveCount(0);
    await noRawErrors(page);
    await input.press('Enter');
    const launcher = page.getByRole('dialog', { name: 'Nueva sesión' });
    await expect(launcher).toBeVisible();
    await launcher.getByRole('button', { name: /Nueva sesión con Claude/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.tab[data-active="true"]')).toContainText('sesión nueva');
    await expect(page.getByLabel('Mensaje para el agente')).toBeVisible();
    await noRawErrors(page);
  });

  test('una ruta inexistente se rechaza con su motivo, no con un error de protocolo', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', legacy: '1' });
    await page.getByRole('button', { name: 'Proyectos' }).click();
    await page.getByRole('button', { name: /Añadir carpeta/ }).click();
    const add = page.getByRole('dialog', { name: 'Añadir carpeta' });
    await add.getByRole('combobox').fill('/home/wiwo/no-existe');
    await add.getByRole('button', { name: 'Añadir proyecto' }).click();
    await expect(add.getByRole('alert')).toContainText(/no existe/);
    await noRawErrors(page);
  });

  for (const [name, view, expected] of [
    ['documentación', 'docs', /no ofrece la documentación/],
    ['uso', 'usage', /no informa del uso/],
  ] as const) {
    test(`${name}: explica que el servicio aún no lo ofrece`, async ({ page }) => {
      await openApp(page, { stream: 'off', motion: 'none', legacy: '1', view });
      await expect(page.getByText(expected).first()).toBeVisible();
      await noRawErrors(page);
    });
  }

  test('importar de GitHub explica que el servicio no clona', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', legacy: '1' });
    await page.getByRole('button', { name: 'Proyectos' }).click();
    await page.keyboard.press('Control+g');
    const dialog = page.getByRole('dialog', { name: 'Clonar de GitHub' });
    await dialog.getByLabel('Repositorio').fill('wiwo/agent-team');
    await expect(dialog.getByRole('alert')).toContainText('no puede clonar desde GitHub');
    await noRawErrors(page);
  });
});

test.describe('primer uso', () => {
  for (const skin of SKINS) {
    test(`${skin}: sin proyectos la app guía a añadir uno y luego a crear una sesión`, async ({ page }) => {
      await openApp(page, { skin, stream: 'off', motion: 'none', empty: '1' });
      await expect(page.getByRole('heading', { name: 'Añade tu primer proyecto' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Primeros pasos' }).getByRole('listitem')).toHaveCount(3);
      await page.getByRole('button', { name: 'Añadir proyecto' }).click();
      const add = page.getByRole('dialog', { name: 'Añadir carpeta' });
      const input = add.getByRole('combobox', { name: 'Ruta de la carpeta' });
      await input.fill('~/vacio/nuevo-proyecto');
      await input.press('Enter');
      await page.getByRole('dialog', { name: 'Nueva sesión' }).getByRole('button', { name: /Nueva sesión con Claude/ }).click();
      await expect(page.locator('.tab[data-active="true"]')).toContainText('sesión nueva');
      await expect(page.getByLabel('Mensaje para el agente')).toBeVisible();
    });
  }

  test('con proyectos pero sin sesiones ofrece crear una', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', empty: '1' });
    await page.getByRole('button', { name: 'Añadir proyecto' }).click();
    const input = page.getByRole('dialog', { name: 'Añadir carpeta' }).getByRole('combobox', { name: 'Ruta de la carpeta' });
    await input.fill('~/vacio/nuevo-proyecto');
    await input.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Ninguna sesión abierta' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nueva sesión' }).first()).toBeVisible();
  });
});
