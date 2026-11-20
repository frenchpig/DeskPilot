/**
 * Detalle de la actividad en el chat: pasos agrupados, fila de herramienta con ruta resaltada, detalle bajo demanda
 * (Entrada/Salida, recorte, diff), razonamiento persistido y que ninguna piel dibuje el detalle neutro en rojo.
 */
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp } from './helpers.ts';

/** Lleva al chat la fila que contiene ese texto (la lista está virtualizada). */
async function reveal(page: Page, text: string | RegExp): Promise<void> {
  const scroller = page.locator('.vlist').first();
  for (let i = 0; i < 40; i++) {
    if (await page.getByText(text).first().isVisible().catch(() => false)) return;
    await scroller.evaluate((el) => el.scrollBy(0, 400));
    await page.waitForTimeout(40);
  }
}

test.describe('detalle de herramientas', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none', skin: 'aero' });
  });

  test('los pasos consecutivos forman un grupo con total, y se abre para ver todos', async ({ page }) => {
    const group = page.locator('.stg').filter({ hasText: 'Pasos' }).last();
    await group.scrollIntoViewIfNeeded();
    await expect(group.locator('.stg__head')).toHaveAttribute('aria-expanded', 'false');
    await group.locator('.stg__head').click();
    await expect(group.locator('.stg__head')).toHaveAttribute('aria-expanded', 'true');
    await expect(group.locator('.stg__item').first()).toBeVisible();
  });

  test('una herramienta terminada no repite el estado y la ruta resalta el archivo', async ({ page }) => {
    const done = page.locator('.tool[data-status="Done"]').first();
    await done.scrollIntoViewIfNeeded();
    await expect(done.locator('.tool__state-text')).toHaveCount(0);
    await expect(done.locator('.tool__prefix')).toHaveCount(0);
  });

  test('al expandir una herramienta pide el detalle y muestra Entrada y Salida sin rojo', async ({ page }) => {
    const group = page.locator('.stg').last();
    await group.scrollIntoViewIfNeeded();
    await group.locator('.stg__head').click();
    const bash = group.locator('.tool').filter({ hasText: 'cargo test -p desktop-tauri supervisor -- --nocapture' });
    await bash.locator('.tool__line').click();
    const entrada = bash.getByRole('group', { name: 'Entrada' });
    const salida = bash.getByRole('group', { name: 'Salida' });
    await expect(entrada).toContainText('cargo test');
    await expect(salida).toBeVisible();
    await expect(salida).toHaveAttribute('data-tone', 'neutral');
    await expect(bash.locator('.tdet__trunc')).toContainText('recortado');
    const pre = salida.locator('.tdet__pre');
    expect(await pre.evaluate((el) => getComputedStyle(el).maxHeight)).toBe('220px');
  });

  test('el estado expandido sobrevive al desplazar la lista virtualizada', async ({ page }) => {
    const big = (): ReturnType<Page['locator']> => page.locator('.stg').filter({ has: page.locator('.stg__head[aria-label*="Pasos del agente: "]:not([aria-label*=": 2 herramientas"])') }).last();
    const group = big();
    await group.scrollIntoViewIfNeeded();
    await group.locator('.stg__head').click();
    await expect(group.locator('.stg__head')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.vlist').first().evaluate((el) => el.scrollTo(0, 0));
    await page.waitForTimeout(150);
    for (let i = 0; i < 60 && (await big().count()) === 0; i++) {
      await page.locator('.vlist').first().evaluate((el) => el.scrollBy(0, 300));
      await page.waitForTimeout(40);
    }
    const again = big();
    await again.scrollIntoViewIfNeeded();
    await expect(again.locator('.stg__head')).toHaveAttribute('aria-expanded', 'true');
  });

  test('el razonamiento persistido muestra el número de líneas y su primera frase', async ({ page }) => {
    await reveal(page, 'Razonamiento');
    const think = page.locator('.think[data-done="true"]').first();
    await expect(think.locator('.think__label')).toHaveText('Razonamiento');
    await expect(think.locator('.think__count')).toHaveText('3 líneas');
    await expect(think.locator('.think__peek')).toContainText('El supervisor debe reintentar');
  });
});

test.describe('el detalle neutro no es rojo en ninguna piel', () => {
  for (const skin of SKINS) {
    test(skin, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1400 });
      await openApp(page, { stream: 'off', motion: 'none', skin });
      const group = page.locator('.stg').last();
      await group.scrollIntoViewIfNeeded();
      await group.locator('.stg__head').click();
      const bash = group.locator('.tool').filter({ hasText: 'cargo test -p desktop-tauri supervisor -- --nocapture' });
      await bash.locator('.tool__line').click();
      const pre = bash.getByRole('group', { name: 'Salida' }).locator('.tdet__pre');
      await expect(pre).toBeVisible();
      const [r, g, b] = (await pre.evaluate((el) => getComputedStyle(el).color)).match(/\d+(\.\d+)?/g)!.map(Number);
      // Rojo dominante = el color de error: la salida correcta nunca debe pintarse así.
      expect(r > 150 && g < 110 && b < 110).toBe(false);
    });
  }
});
