/** Apariencia (Alt+T): piel, movimiento y tamaño con vista previa; guardar, cancelar, restaurar; importar y exportar JSON. */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { SKINS, skinsOfFamily } from './helpers.ts';

const html = (page: Page) => page.locator('html');
const saveButton = (page: Page) => page.getByRole('button', { name: 'Guardar', exact: true });
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancelar', exact: true });
const stored = (page: Page, key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), key);

async function openAppearance(page: Page, params: Record<string, string> = {}): Promise<void> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`/?${new URLSearchParams({ stream: 'off', ...params })}`);
  await page.waitForSelector('html[data-ready="true"]');
  await page.keyboard.press('Alt+t');
  await expect(page.getByRole('heading', { name: 'Apariencia', level: 2 })).toBeVisible();
}

test.describe('apariencia', () => {
  test('Alt+T abre la apariencia; la vista previa se aplica al instante y Guardar la conserva', async ({ page }) => {
    await openAppearance(page);
    await expect(page.getByText('Todo guardado.')).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();
    await page.getByText('Neo Wiwo', { exact: true }).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'glass');
    await expect(page.getByText('Sin guardar: piel, mascota.')).toBeVisible();
    await saveButton(page).click();
    await expect(page.getByText('Apariencia guardada.')).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();
    expect(await stored(page, 'atc.prefs')).toMatchObject({ skin: 'glass' });
  });

  test('Cancelar vuelve a lo guardado, piel, movimiento y tamaño', async ({ page }) => {
    await openAppearance(page, { motion: 'full' });
    await page.getByText('Frutiger Aero', { exact: true }).click();
    await page.getByText('Sutil', { exact: true }).click();
    await page.getByText('Muy grande', { exact: true }).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'aero');
    await expect(html(page)).toHaveAttribute('data-size', 'xl');
    await expect(page.getByText('Sin guardar: piel, movimiento, tamaño, mascota.')).toBeVisible();
    await cancelButton(page).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'crt');
    await expect(html(page)).toHaveAttribute('data-motion', 'full');
    await expect(html(page)).toHaveAttribute('data-size', 'md');
    await expect(saveButton(page)).toBeDisabled();
  });

  test('salir sin guardar descarta la vista previa', async ({ page }) => {
    await openAppearance(page);
    await page.getByText('TUI simulada', { exact: true }).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'tui');
    await page.keyboard.press('F1');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
    await expect(html(page)).toHaveAttribute('data-skin', 'crt');
    expect(await stored(page, 'atc.prefs')).toMatchObject({ skin: 'crt' });
  });

  test('Restaurar valores deja la piel CRT, movimiento completo y tamaño normal como vista previa', async ({ page }) => {
    await openAppearance(page, { skin: 'glass', motion: 'none', size: 'lg' });
    await page.getByRole('button', { name: 'Restaurar valores' }).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'crt');
    await expect(html(page)).toHaveAttribute('data-motion', 'full');
    await expect(html(page)).toHaveAttribute('data-size', 'md');
    await expect(page.getByText('Valores por defecto en vista previa. Guarda para conservarlos.')).toBeVisible();
  });

  test('el tamaño persiste entre recargas y cambia la tipografía', async ({ page }) => {
    await openAppearance(page);
    const small = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs-3').trim());
    await page.getByText('Grande', { exact: true }).click();
    const large = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs-3').trim());
    expect(parseFloat(large)).toBeGreaterThan(parseFloat(small));
    await saveButton(page).click();
    expect(await stored(page, 'atc.appearance')).toEqual({ size: 'lg' });
    await page.reload();
    await page.waitForSelector('html[data-ready="true"]');
    await expect(html(page)).toHaveAttribute('data-size', 'lg');
  });

  test('exportar: el JSON refleja las preferencias, se copia y se descarga', async ({ page }) => {
    await openAppearance(page, { skin: 'tui', motion: 'subtle', size: 'sm' });
    const box = page.getByRole('textbox', { name: 'Archivo de apariencia (JSON)' });
    expect(JSON.parse(await box.inputValue())).toEqual({ format: 'agent-team-appearance', version: 1, skin: 'tui', motion: 'subtle', size: 'sm', mascot: 'robot' });
    await page.getByRole('button', { name: 'Copiar' }).click();
    await expect(page.getByText('JSON copiado al portapapeles.')).toBeVisible();
    expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toMatchObject({ skin: 'tui', size: 'sm' });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('agent-team-apariencia.json');
    expect(JSON.parse(readFileSync((await file.path()) as string, 'utf8'))).toMatchObject({ format: 'agent-team-appearance', skin: 'tui' });
  });

  test('importar: un JSON válido se aplica como vista previa; uno inválido se rechaza sin cambiar nada', async ({ page }) => {
    await openAppearance(page);
    const box = page.getByRole('textbox', { name: 'Archivo de apariencia (JSON)' });
    await box.fill(JSON.stringify({ format: 'agent-team-appearance', version: 1, skin: 'aero', size: 'xl' }));
    await page.getByRole('button', { name: 'Aplicar el JSON' }).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'aero');
    await expect(html(page)).toHaveAttribute('data-size', 'xl');
    await expect(page.getByText('Importado: cambia piel, tamaño, mascota. Guarda para conservarlo.')).toBeVisible();

    await box.fill(JSON.stringify({ format: 'agent-team-appearance', version: 1, skin: 'glass', motion: 'turbo' }));
    await page.getByRole('button', { name: 'Aplicar el JSON' }).click();
    await expect(page.getByText(/Valor no válido en «motion»/)).toBeVisible();
    await expect(html(page)).toHaveAttribute('data-skin', 'aero');

    await box.fill('esto no es json');
    await page.getByRole('button', { name: 'Aplicar el JSON' }).click();
    await expect(page.getByText('No es un JSON válido.')).toBeVisible();
  });

  test('importar desde un archivo', async ({ page }) => {
    await openAppearance(page);
    await page.locator('input[type="file"]').setInputFiles({
      name: 'mi-apariencia.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'agent-team-appearance', version: 1, skin: 'glass', motion: 'none' })),
    });
    await expect(html(page)).toHaveAttribute('data-skin', 'glass');
    await expect(html(page)).toHaveAttribute('data-motion', 'none');
    await expect(page.getByRole('textbox', { name: 'Archivo de apariencia (JSON)' })).toHaveValue(/"skin": "glass"/);
  });

  test('un archivo demasiado grande se rechaza', async ({ page }) => {
    await openAppearance(page);
    await page.locator('input[type="file"]').setInputFiles({ name: 'grande.json', mimeType: 'application/json', buffer: Buffer.alloc(9 * 1024, 'x') });
    await expect(page.getByText('El archivo supera 8 KiB.')).toBeVisible();
  });

  test('el selector de piel, movimiento y tamaño funciona con teclado', async ({ page }) => {
    await openAppearance(page, { skin: 'tui' });
    await page.getByRole('radio', { name: /Compacto/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(html(page)).toHaveAttribute('data-size', 'md');
    await page.keyboard.press('ArrowRight');
    await expect(html(page)).toHaveAttribute('data-size', 'lg');
  });

  for (const skin of [...SKINS, ...skinsOfFamily('alma')]) {
    test(`la apariencia es legible y completa en la piel ${skin}`, async ({ page }) => {
      await openAppearance(page, { skin, motion: 'none' });
      await expect(page.getByRole('group', { name: 'Tamaño' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Importar y exportar' })).toBeVisible();
    });
  }
});
