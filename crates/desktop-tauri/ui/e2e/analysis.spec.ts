/** Lanzador «Buscar mejoras o auditar…»: se abre desde la paleta, explica cada modo y arma el comando. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openApp } from './helpers.ts';

test('desde la paleta abre el lanzador, valida y lanza una sesión con el comando', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, { stream: 'off', motion: 'none', palette: '1' });
  await page.locator('.palette__search input').fill('mejoras');
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Buscar mejoras o auditar' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.an__cmd')).toHaveText('/equipo-mejoras .');

  const { violations } = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  await dialog.screenshot({ path: 'test-results/analysis-general.png' });

  await dialog.getByRole('radio', { name: /Funcional/ }).check();
  await expect(dialog.getByText('El modo funcional necesita un módulo o carpeta.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Lanzar análisis/ })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Alcance' }).fill('misiones');
  await dialog.getByRole('textbox', { name: /Qué quieres mejorar/ }).fill('que cancelar no pierda trabajo');
  await expect(dialog.locator('.an__cmd')).toHaveText('/equipo-mejoras misiones modo=funcional objetivo="que cancelar no pierda trabajo"');

  await dialog.getByRole('radio', { name: /Auditoría/ }).check();
  await dialog.getByRole('checkbox', { name: /Rápida/ }).check();
  await expect(dialog.getByRole('textbox', { name: /Qué te preocupa/ })).toHaveValue('que cancelar no pierda trabajo');
  await expect(dialog.locator('.an__cmd')).toHaveText('/auditoria-suite proyecto misiones rápida foco="que cancelar no pierda trabajo"');
  await dialog.screenshot({ path: 'test-results/analysis-auditoria.png' });

  await page.getByRole('button', { name: /Lanzar análisis/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.vlist').getByText('/auditoria-suite proyecto misiones rápida', { exact: false })).toBeVisible();
});
