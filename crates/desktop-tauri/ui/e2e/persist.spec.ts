/** Recargar la interfaz conserva vista, pestañas, sesión visible, borrador, panel y posición de lectura. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const composer = (page: Page) => page.getByLabel('Mensaje para el agente');
const activeTab = (page: Page) => page.locator('.tab[data-active="true"]');
const SCROLLER = '.chat .vlist';

/** Marca la página para saber, tras recargar, que de verdad es una página nueva. */
async function mark(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as { __before: boolean }).__before = true; });
}

async function reloaded(page: Page): Promise<void> {
  await page.waitForFunction(() => !(window as unknown as { __before?: boolean }).__before);
  await page.waitForSelector('html[data-ready="true"]');
  await page.waitForTimeout(450);
}

/** Primer mensaje a la vista y cuánto sobresale por arriba (lo mismo que guarda el ancla). */
function firstVisible(page: Page): Promise<{ seq: number; offset: number }> {
  return page.evaluate((selector) => {
    const scroller = document.querySelector(selector) as HTMLElement;
    const top = scroller.getBoundingClientRect().top;
    for (const row of scroller.querySelectorAll<HTMLElement>('.vlist__row')) {
      const rect = row.getBoundingClientRect();
      const seq = row.querySelector<HTMLElement>('[data-seq]')?.dataset.seq;
      if (rect.bottom > top + 1 && seq !== undefined) return { seq: Number(seq), offset: Math.round(top - rect.top) };
    }
    throw new Error('sin mensajes a la vista');
  }, SCROLLER);
}

test.describe('recargar la interfaz', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', history: '400' });
  });

  test('Ctrl+Shift+R conserva la pestaña activa, su orden, el borrador y el panel lateral', async ({ page }) => {
    const tabs = page.locator('.tabs__list .tab');
    expect(await tabs.count()).toBeGreaterThan(1);
    // Se comparan las etiquetas: el estado y el contador de una pestaña oculta solo se conocen mientras se mira esa sesión.
    const labels = (): Promise<string[]> => page.locator('.tabs__list .tab__label').allInnerTexts();
    const order = await labels();
    await tabs.nth(1).click();
    const active = await activeTab(page).locator('.tab__label').innerText();
    await composer(page).fill('borrador que no debe perderse');
    await page.getByRole('button', { name: 'Mostrar u ocultar el panel lateral' }).click();
    await expect(page.getByRole('button', { name: 'Mostrar u ocultar el panel lateral' })).toHaveAttribute('aria-pressed', 'false');
    await mark(page);

    await page.keyboard.press('Control+Shift+R');
    await reloaded(page);

    expect(await labels()).toEqual(order);
    expect(await activeTab(page).locator('.tab__label').innerText()).toBe(active);
    await expect(composer(page)).toHaveValue('borrador que no debe perderse');
    await expect(page.getByRole('button', { name: 'Mostrar u ocultar el panel lateral' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('el comando de la paleta «Recargar interfaz» recarga y conserva la vista', async ({ page }) => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Ir a uso');
    await page.keyboard.press('Enter');
    await expect(page.locator('main[data-view="usage"]')).toBeVisible();
    await mark(page);

    await page.keyboard.press('Control+k');
    await page.keyboard.type('Recargar interfaz');
    await page.keyboard.press('Enter');
    await reloaded(page);

    await expect(page.locator('main[data-view="usage"]')).toBeVisible();
  });

  test('un ?view= explícito manda sobre la vista guardada', async ({ page }) => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Ir a uso');
    await page.keyboard.press('Enter');
    await expect(page.locator('main[data-view="usage"]')).toBeVisible();
    await page.waitForTimeout(400);
    await openApp(page, { stream: 'off', motion: 'none', view: 'docs' });
    await expect(page.locator('main[data-view="docs"]')).toBeVisible();
  });

  test('recargar mantiene el mensaje al que se había desplazado la lectura', async ({ page }) => {
    await expect(page.locator(SCROLLER)).toBeVisible();
    await page.evaluate((selector) => {
      const scroller = document.querySelector(selector) as HTMLElement;
      scroller.dispatchEvent(new WheelEvent('wheel'));
      scroller.scrollTop = scroller.scrollHeight * 0.45;
    }, SCROLLER);
    await page.waitForTimeout(700);
    const before = await firstVisible(page);
    expect(before.seq).toBeGreaterThan(0);
    await mark(page);

    await page.keyboard.press('Control+Shift+R');
    await reloaded(page);

    await expect.poll(async () => (await firstVisible(page)).seq).toBe(before.seq);
    expect(Math.abs((await firstVisible(page)).offset - before.offset)).toBeLessThanOrEqual(3);
  });

  test('si estaba al final sigue al final tras recargar', async ({ page }) => {
    await expect(page.locator(SCROLLER)).toBeVisible();
    await page.waitForTimeout(700);
    await mark(page);
    await page.keyboard.press('Control+Shift+R');
    await reloaded(page);
    const gap = () => page.evaluate((selector) => {
      const s = document.querySelector(selector) as HTMLElement;
      return s.scrollHeight - s.scrollTop - s.clientHeight;
    }, SCROLLER);
    await expect.poll(gap).toBeLessThan(48);
  });
});

test.describe('estado guardado inválido', () => {
  for (const [name, value] of [['corrupto', '{no es json'], ['de otra versión', JSON.stringify({ v: 999, data: { view: 'usage' } })], ['con campos de otro tipo', JSON.stringify({ v: 1, data: { view: 3, openTabs: 'x', scroll: 5 } })]] as const) {
    test(`${name}: la app arranca con los valores por defecto`, async ({ page }) => {
      await page.addInitScript((text) => localStorage.setItem('atc.ui', text), value);
      await openApp(page, { stream: 'off', motion: 'none' });
      await expect(page.locator('main[data-view="chat"]')).toBeVisible();
      await expect(activeTab(page)).toHaveCount(1);
    });
  }
});
