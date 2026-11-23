/** Estados de conexión y carga, y comportamiento del historial con el servidor simulado. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

test('muestra un esqueleto mientras carga la conversación', async ({ page }) => {
  // La latencia fija cuánto dura el esqueleto: debe superar con holgura el intervalo de sondeo de Playwright.
  await page.goto('/?stream=off&latency=1500&motion=none');
  await expect(page.getByRole('status', { name: 'Cargando la conversación' })).toBeVisible();
  await expect(page.getByRole('log', { name: 'Conversación' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('status', { name: 'Cargando la conversación' })).toBeHidden();
});

test('un corte del puente muestra el aviso y se recupera sin perder la conversación', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
  const rows = await page.locator('.vlist__row').count();
  expect(rows).toBeGreaterThan(0);
  await page.evaluate(() => (window as unknown as { __mockIpc: { simulateOutage(ms: number): void } }).__mockIpc.simulateOutage(900));
  await expect(page.locator('.conn')).toContainText('Reconectando');
  await expect(page.locator('.conn')).toBeHidden({ timeout: 10_000 });
  await expect(page.locator('.vlist__row').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
});

test('un reinicio gracioso del servicio avisa sin bloquear y se apaga al volver', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
  await page.evaluate(() => void (window as unknown as { __mockIpc: { simulateRestart(o: object): Promise<void> } }).__mockIpc.simulateRestart({ busy: 2, stepMs: 700, downMs: 900, updatedMs: 1500 }));
  const banner = page.locator('.conn');
  await expect(banner).toContainText('Reiniciando el servicio para actualizar');
  await expect(banner).toContainText('esperando 2 turnos');
  await expect(banner).toHaveAttribute('aria-live', 'polite');
  await page.getByLabel('Mensaje para el agente').fill('durante el reinicio');
  await page.getByLabel('Mensaje para el agente').press('Enter');
  await expect(page.locator('.vlist').getByText('durante el reinicio')).toBeVisible({ timeout: 5_000 });
  await expect(banner).toContainText('Reconectando', { timeout: 10_000 });
  await expect(banner).toContainText('Servicio actualizado; reanudando sesiones', { timeout: 10_000 });
  await expect(banner).toBeHidden({ timeout: 10_000 });
});

test('un servicio antiguo muestra un aviso informativo y la conversación sigue funcionando', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none', legacy: '1' });
  await expect(page.locator('.conn')).toContainText('Servicio antiguo');
  await page.getByLabel('Mensaje para el agente').fill('mensaje en modo degradado');
  await page.getByLabel('Mensaje para el agente').press('Enter');
  await expect(page.locator('.vlist').getByText('mensaje en modo degradado')).toBeVisible({ timeout: 5_000 });
});

test('cargar historia anterior no mueve lo que se está leyendo', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none', history: '600', page: '100' });
  const list = page.locator('.vlist');
  await list.hover();
  const total = () => list.evaluate((el) => (el.querySelector('.vlist__inner') as HTMLElement).getBoundingClientRect().height);
  const rowsAt = () => list.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const row = [...el.querySelectorAll('.vlist__row')].find((r) => r.getBoundingClientRect().top >= box.top + 4 && /Revisa el módulo \d+/.test(r.textContent ?? ''));
    return row ? { text: (row.textContent ?? '').trim(), top: row.getBoundingClientRect().top - box.top } : null;
  });
  const userScroll = async (top: number) => {
    await page.mouse.wheel(0, -1);
    await list.evaluate((el, t) => { el.scrollTop = t; }, top);
    await page.waitForTimeout(120);
  };
  await userScroll(1500);
  await userScroll(900);
  const before = await total();
  await userScroll(500);
  const mid = await rowsAt();
  expect(mid).not.toBeNull();
  await expect.poll(total, { timeout: 8_000 }).toBeGreaterThan(before + 5_000);
  await page.waitForTimeout(300);
  const found = await list.evaluate((el, text) => {
    const box = el.getBoundingClientRect();
    const row = [...el.querySelectorAll('.vlist__row')].find((r) => (r.textContent ?? '').trim() === text);
    return row ? row.getBoundingClientRect().top - box.top : null;
  }, mid?.text ?? '');
  expect(found).not.toBeNull();
  expect(Math.abs((found as number) - (mid?.top ?? 0))).toBeLessThan(12);
});

/** Cajas (arriba y abajo) de las regiones del shell que el aviso desplaza. */
async function regionBoxes(page: Page): Promise<Record<string, { top: number; bottom: number }>> {
  return page.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r ? { top: r.top, bottom: r.bottom } : { top: -1, bottom: -1 };
    };
    return { conn: box('[data-region="conn"]'), rail: box('[data-region="rail"]'), center: box('[data-region="center"]'), status: box('.sbar') };
  });
}

for (const size of [{ width: 1280, height: 800 }, { width: 1000, height: 700 }]) {
  test(`el aviso de conexión es una fila propia del grid (${size.width} px) y sin aviso mide 0`, async ({ page }) => {
    await page.setViewportSize(size);
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.locator('[data-region="conn"]')).toHaveCount(0);
    await expect(page.locator('.shell')).toHaveAttribute('data-banner', 'false');
    const calm = await regionBoxes(page);
    expect(calm.rail.top).toBe(calm.center.top);

    await page.goto(`/?${new URLSearchParams({ stream: 'off', motion: 'none', legacy: '1' })}`);
    await page.waitForSelector('html[data-ready="true"]');
    const banner = page.locator('[data-region="conn"]');
    await expect(banner).toContainText('Servicio antiguo');
    await expect(page.locator('.shell')).toHaveAttribute('data-banner', 'true');
    await expect(banner).toHaveAttribute('data-role', 'banner');
    expect(await banner.evaluate((el) => el.parentElement?.classList.contains('shell'))).toBe(true);
    await page.waitForTimeout(300);
    const shown = await regionBoxes(page);
    const height = shown.conn.bottom - shown.conn.top;
    expect(height).toBeGreaterThan(0);
    expect(shown.rail.top).toBeGreaterThanOrEqual(shown.conn.bottom - 0.5);
    expect(shown.center.top).toBeGreaterThanOrEqual(shown.conn.bottom - 0.5);
    expect(shown.center.top - calm.center.top).toBeCloseTo(height, 0);
    expect(shown.status.top).toBeCloseTo(calm.status.top, 0);
    expect(await page.evaluate(() => document.querySelector('[data-region="center"]')!.contains(document.querySelector('.conn')))).toBe(false);
  });
}
