/**
 * Piel Bitácora (revamp R4): a 1000 px la cabecera del chat y la barra de estado no se rompen, el título de sesión no se
 * trunca, el cielo (canvas 2D de `effects.ts`) existe mientras la piel está activa y se retira al dejarla, y `.shell`
 * nunca lleva `transform`.
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

async function boot(page: Page, width: number, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await openApp(page, { skin: 'bitacora', motion: 'none', stream: 'frozen', perm: '0', ...extra });
}

test('a 1000 px el menú «…» queda en la misma línea que los demás controles de la cabecera', async ({ page }) => {
  await boot(page, 1000);
  const tops = await page.locator('[data-region="center"] [data-role="head"] button').evaluateAll((els) =>
    els.filter((el) => (el as HTMLElement).offsetParent !== null).map((el) => Math.round(el.getBoundingClientRect().top)),
  );
  expect(tops.length).toBeGreaterThan(2);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(6);
});

test('a 1000 px la barra de estado no recorta su contenido', async ({ page }) => {
  await boot(page, 1000);
  const bar = page.locator('[data-region="status"]');
  const overflow = await bar.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const clipped = [...el.children].filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1 || r.bottom > box.bottom + 1 || r.top < box.top - 1);
    });
    return { scroll: el.scrollWidth - el.clientWidth, clipped: clipped.map((c) => c.className) };
  });
  expect(overflow.scroll).toBeLessThanOrEqual(1);
  expect(overflow.clipped).toEqual([]);
});

test('el título de sesión de la cabecera se ve entero (no queda cortado con puntos suspensivos)', async ({ page }) => {
  await boot(page, 1280);
  const title = page.locator('[data-region="center"] [data-role="title"]').first();
  await expect(title).toBeVisible();
  const cut = await title.evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
  expect(cut).toBe(false);
});

test('el cielo existe con la piel activa, se retira al cambiar de piel y `.shell` no lleva transform', async ({ page }) => {
  await boot(page, 1280);
  await expect(page.locator('canvas.fx-bt-sky')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-sky', 'on');
  const transform = await page.locator('.shell').evaluate((el) => getComputedStyle(el).transform);
  expect(transform).toBe('none');
  await page.keyboard.press('Alt+t');
  await page.getByText('Golpe de Teatro', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'golpe');
  await expect(page.locator('canvas.fx-bt-sky')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-sky', 'on');
});
