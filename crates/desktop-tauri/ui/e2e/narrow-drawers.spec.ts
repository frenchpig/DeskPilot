/**
 * Cajones de la ventana estrecha (≤ 1099 px): el árbol y el panel lateral son cajones superpuestos, uno a la vez, que se
 * abren con los botones de la rail y de las pestañas, se cierran con Esc, clic fuera o al navegar, y mueven el foco.
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const NARROW = { width: 1000, height: 700 } as const;
const TREE_BUTTON = 'Panel de sesiones';
const SIDE_BUTTON = 'Mostrar u ocultar el panel lateral';

/** Abre la maqueta a 1000×700 sin movimiento. */
async function openNarrow(page: Page, params: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize(NARROW);
  await openApp(page, { motion: 'none', ...params });
}

const drawerAttr = (page: Page) => page.locator('html').getAttribute('data-drawer');
const focusedRegion = (page: Page) => page.evaluate(() => document.activeElement?.closest('[data-region]')?.getAttribute('data-region') ?? null);

/** Caja de contenido de `.shell` (sin su padding): las pieles con marco, como el bisel de CRT, restan ancho útil. */
const shellContent = (page: Page) =>
  page.evaluate(() => {
    const shell = document.querySelector('.shell')!;
    const box = shell.getBoundingClientRect();
    const style = getComputedStyle(shell);
    const left = box.left + parseFloat(style.paddingLeft);
    return { left, right: box.right - parseFloat(style.paddingRight), width: box.right - parseFloat(style.paddingRight) - left };
  });

test('en estrecho el árbol y el lateral no son columnas: arrancan cerrados y el centro ocupa el ancho', async ({ page }) => {
  await openNarrow(page);
  await expect(page.locator('html')).toHaveAttribute('data-narrow', 'on');
  await expect(page.locator('html')).toHaveAttribute('data-drawer', '');
  await expect(page.locator('[data-region="tree"]')).toHaveCount(0);
  await expect(page.locator('[data-region="side"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: TREE_BUTTON })).toHaveAttribute('aria-expanded', 'false');
  const { center, rail } = await page.evaluate(() => ({
    center: document.querySelector('[data-region="center"]')!.getBoundingClientRect().width,
    rail: document.querySelector('[data-region="rail"]')!.getBoundingClientRect().width,
  }));
  expect(center + rail).toBeGreaterThan((await shellContent(page)).width - 24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('el árbol se abre desde la rail como cajón, con el foco dentro, sin empujar el centro, y Esc lo cierra devolviendo el foco', async ({ page }) => {
  await openNarrow(page);
  const centerBefore = await page.locator('[data-region="center"]').boundingBox();
  const button = page.getByRole('button', { name: TREE_BUTTON });
  await button.click();
  await expect(page.locator('html')).toHaveAttribute('data-drawer', 'tree');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const tree = page.locator('[data-region="tree"]');
  await expect(tree).toBeVisible();
  await expect(tree).toBeFocused();
  expect(await page.locator('[data-region="center"]').boundingBox()).toEqual(centerBefore);
  const box = (await tree.boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(box.x + box.width).toBeLessThanOrEqual(NARROW.width);
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-drawer', '');
  await expect(tree).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('el panel lateral se abre desde las pestañas, el clic fuera lo cierra y el foco vuelve a su botón', async ({ page }) => {
  await openNarrow(page);
  const button = page.getByRole('button', { name: SIDE_BUTTON });
  await button.click();
  await expect(page.locator('html')).toHaveAttribute('data-drawer', 'side');
  const side = page.locator('[data-region="side"]');
  await expect(side).toBeVisible();
  await expect.poll(() => focusedRegion(page)).toBe('side');
  const box = (await side.boundingBox())!;
  expect(box.x + box.width).toBeGreaterThan((await shellContent(page)).right - 4);
  await page.locator('[data-role="scrim"]').click({ position: { x: 100, y: 200 } });
  await expect(page.locator('html')).toHaveAttribute('data-drawer', '');
  await expect(side).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('nunca quedan los dos cajones abiertos: abrir uno cierra el otro', async ({ page }) => {
  await openNarrow(page);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await expect(page.locator('[data-region="tree"]')).toBeVisible();
  await page.getByRole('button', { name: SIDE_BUTTON }).click();
  await expect(page.locator('html')).toHaveAttribute('data-drawer', 'side');
  await expect(page.locator('[data-region="side"]')).toBeVisible();
  await expect(page.locator('[data-region="tree"]')).toHaveCount(0);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await expect(page.locator('html')).toHaveAttribute('data-drawer', 'tree');
  await expect(page.locator('[data-region="side"]')).toHaveCount(0);
  await expect(page.locator('[data-role="drawer"]')).toHaveCount(1);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  expect(await drawerAttr(page)).toBe('');
});

test('elegir una sesión en el cajón del árbol lo cierra', async ({ page }) => {
  await openNarrow(page);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await page.locator('[data-region="tree"] .sess').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-drawer', '');
  await expect(page.locator('[data-region="tree"]')).toHaveCount(0);
});

test('Esc con un diálogo abierto cierra el diálogo y deja el cajón', async ({ page }) => {
  await openNarrow(page);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await page.getByRole('button', { name: 'Nueva sesión', exact: true }).first().click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-drawer', 'tree');
});

test('ensanchar la ventana descarta el cajón y devuelve las columnas', async ({ page }) => {
  await openNarrow(page);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await expect(page.locator('html')).toHaveAttribute('data-drawer', 'tree');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('html')).toHaveAttribute('data-narrow', 'off');
  await expect(page.locator('html')).toHaveAttribute('data-drawer', '');
  await expect(page.locator('[data-role="drawer"]')).toHaveCount(0);
  await expect(page.locator('[data-region="tree"]')).toBeVisible();
  await page.setViewportSize(NARROW);
  await expect(page.locator('html')).toHaveAttribute('data-narrow', 'on');
  await expect(page.locator('[data-region="tree"]')).toHaveCount(0);
});

test('en ventana ancha los botones siguen alternando columnas, sin cajones', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { motion: 'none' });
  await expect(page.locator('html')).toHaveAttribute('data-drawer', '');
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await expect(page.locator('[data-region="tree"]')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-tree', 'off');
  await expect(page.locator('[data-role="drawer"]')).toHaveCount(0);
  await page.getByRole('button', { name: TREE_BUTTON }).click();
  await expect(page.locator('[data-region="tree"]')).toBeVisible();
});

for (const skin of ['glass', 'tui', 'unix', 'aero', 'crt']) {
  test(`cajón sobre la piel ${skin} a 1000 px: legible, dentro de la ventana y sin desbordar`, async ({ page }) => {
    await openNarrow(page, { skin });
    await page.getByRole('button', { name: TREE_BUTTON }).click();
    const tree = page.locator('[data-region="tree"]');
    await expect(tree).toBeVisible();
    const m = await page.evaluate(() => {
      const drawer = document.querySelector('[data-role="drawer"]')!.getBoundingClientRect();
      const status = document.querySelector('.sbar')?.getBoundingClientRect();
      return { left: drawer.left, right: drawer.right, bottom: drawer.bottom, status: status?.top ?? innerHeight, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    expect(m.left).toBeGreaterThanOrEqual(0);
    expect(m.right).toBeLessThanOrEqual(NARROW.width + 1);
    expect(m.bottom).toBeLessThanOrEqual(m.status + 1);
    expect(m.overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/drawer-${skin}-1000.png`, animations: 'disabled' });
  });
}
