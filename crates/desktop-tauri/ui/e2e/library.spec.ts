/** Visor de Markdown reutilizable: AST, resaltado con lenguajes lazy y Worker para bloques grandes. */
import { expect, test } from '@playwright/test';
import { openApp } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none', view: 'docs' });
});

test('F1 abre la documentación y F8 los planes', async ({ page }) => {
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.keyboard.press('F1');
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Documentación' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F8');
  await expect(page.getByRole('button', { name: 'Planes' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('checkbox', { name: 'Hecho' }).first()).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Plan: transporte y supervisor' })).toBeVisible();
});

test('abre el primer archivo, muestra el índice y salta a una sección', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Agent Team', level: 3 })).toBeVisible();
  await page.getByRole('button', { name: /Arquitectura/ }).click();
  const toc = page.getByRole('navigation', { name: 'Índice del documento' });
  await expect(toc).toBeVisible();
  await toc.getByRole('button', { name: 'Seguridad' }).click();
  await expect(page.locator('#seguridad')).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Tabla' })).toBeVisible();
  await expect(page.locator('blockquote')).toContainText('nunca se reinicia');
});

test('el código se resalta al verse, con el lenguaje cargado bajo demanda', async ({ page }) => {
  const chunks: string[] = [];
  page.on('request', (r) => { if (/\/assets\/rust-.*\.js/.test(r.url())) chunks.push(r.url()); });
  await page.getByRole('button', { name: /Arquitectura/ }).click();
  const code = page.locator('.code__pre').first();
  await expect(code).toHaveAttribute('data-highlighted', 'true');
  await expect(code.locator('.tk--kw').first()).toBeVisible();
  expect(chunks.length).toBe(1);
});

test('un bloque de más de 20 KB se resalta en un Worker', async ({ page }) => {
  const worker = page.waitForEvent('worker');
  await page.getByRole('button', { name: /Ejemplo grande/ }).click();
  await worker;
  const code = page.locator('.code__pre').first();
  await expect(code).toHaveAttribute('data-highlighted', 'true', { timeout: 20_000 });
  expect(await code.locator('.code__line').count()).toBeGreaterThan(600);
});

test('el texto de un enlace inseguro no se convierte en enlace', async ({ page }) => {
  expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
});
