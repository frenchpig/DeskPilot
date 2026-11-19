/** Documentación (F1): lista por frontmatter (título, descripción, orden, carpeta), búsqueda e índice del documento. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const list = (page: Page) => page.getByRole('navigation', { name: 'Documentos' });

test.beforeEach(async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none', view: 'docs' });
});

test('la lista sigue el orden del frontmatter, con descripciones y la carpeta como grupo', async ({ page }) => {
  const items = list(page).getByRole('button');
  await expect(items).toHaveCount(6);
  const titles = await list(page).locator('.item__title').allTextContents();
  expect(titles).toEqual(['Índice', 'Arquitectura', 'Atajos', 'Ejemplo grande', 'Reporte del grafo', 'Flujo de una misión']);
  await expect(list(page).getByRole('heading', { name: 'misiones' })).toBeVisible();
  await expect(list(page).getByRole('heading', { name: 'General' })).toBeVisible();
  await expect(list(page).getByRole('heading', { name: 'Grafo de código' })).toBeVisible();
  await expect(items.nth(1)).toContainText('Servicio, puente y escritorio');
  await expect(items.first()).toHaveAttribute('aria-current', 'true');
});

test('la búsqueda filtra por título, descripción y carpeta', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Buscar en la documentación' });
  await search.fill('puente');
  await expect(list(page).getByRole('button')).toHaveCount(1);
  await expect(list(page).getByRole('button').first()).toContainText('Arquitectura');
  await search.fill('misiones');
  await expect(list(page).getByRole('button')).toHaveCount(1);
  await search.fill('zzz');
  await expect(page.getByText('Nada coincide con la búsqueda.')).toBeVisible();
  await search.fill('');
  await expect(list(page).getByRole('button')).toHaveCount(6);
});

test('abrir un documento muestra su ruta y su descripción, y el índice salta a una sección', async ({ page }) => {
  await list(page).getByRole('button', { name: /Flujo de una misión/ }).click();
  await expect(page.getByText('docs/misiones/flujo.md')).toBeVisible();
  await expect(page.getByText('Cómo avanza una misión del plan a la entrega').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Flujo de una misión', level: 3 })).toBeVisible();
  const toc = page.getByRole('navigation', { name: 'Índice del documento' });
  await expect(toc).toBeVisible();
  await toc.getByRole('button', { name: 'Aprobación' }).click();
  await expect(page.locator('#aprobacion')).toBeInViewport();
});

test('cambiar de pestaña a Planes y volver conserva la lista', async ({ page }) => {
  await page.getByRole('button', { name: 'Planes' }).click();
  await expect(page.getByRole('navigation', { name: 'Planes' })).toBeVisible();
  await page.getByRole('button', { name: 'Documentación' }).click();
  await expect(list(page).getByRole('button')).toHaveCount(6);
});
