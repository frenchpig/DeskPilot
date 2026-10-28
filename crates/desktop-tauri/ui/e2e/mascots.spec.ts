/**
 * Mascotas en todas partes y estado con algo pendiente: con un permiso o una pregunta sin responder la cabecera, la pestaña,
 * el árbol, la mascota y el panel dicen «esperando» (no «trabajando»); con una herramienta en curso la mascota del chat y
 * la del panel trabajan con la pose de la herramienta. Capturas de las 4 pieles en `e2e/__screenshots__/mascotas/`.
 */
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp, type Skin } from './helpers.ts';

const DIR = 'e2e/__screenshots__/mascotas';
const VIEWPORT = { width: 1280, height: 800 };

/** Resuelve el permiso y cancela la pregunta que le sigue, para que quede solo la herramienta en curso. */
async function allow(page: Page): Promise<void> {
  const dock = page.locator('.chat__dock');
  await dock.getByRole('button', { name: /^Permitir/ }).first().click();
  await dock.getByRole('button', { name: /^Cancelar/ }).click();
  await expect(dock).toHaveCount(0);
}

/** Cualquier mascota (ASCII o SVG) dentro de `scope`. */
const figure = (page: Page, scope: string) => page.locator(`${scope} :is(.mascot, svg.am, .gm, svg.cm, svg.ca)`).first();

for (const skin of SKINS) {
  test.describe(`mascotas ${skin}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(VIEWPORT);
    });

    test('con un permiso pendiente todo dice «esperando», no «trabajando»', async ({ page }) => {
      await openApp(page, { skin, stream: 'off', motion: 'full' });
      await expect(page.locator('.abar .status')).toHaveAttribute('data-s', 'waiting');
      await expect(page.locator('.tab[data-active="true"] .status')).toHaveAttribute('data-s', 'waiting');
      await expect(page.locator('.sess[aria-current="true"] .status')).toHaveAttribute('data-s', 'waiting');
      await expect(page.locator('[data-box="header"] .status')).toHaveAttribute('data-s', 'waiting');
      await expect(figure(page, '.tree__foot')).toHaveAttribute('data-state', 'waiting');
      await expect(figure(page, '[data-box="header"]')).toHaveAttribute('data-state', 'waiting');
      await expect(figure(page, '.work')).toHaveAttribute('data-state', 'waiting');
      await page.screenshot({ path: `${DIR}/${skin}-permiso-pendiente.png`, animations: 'disabled' });
    });

    test('con una herramienta en curso la mascota trabaja y toma la pose de la herramienta', async ({ page }) => {
      await openApp(page, { skin, stream: 'off', motion: 'full' });
      await allow(page);
      await expect(page.locator('.abar .status')).toHaveAttribute('data-s', 'busy');
      await expect(figure(page, '.work')).toHaveAttribute('data-state', 'running');
      await expect(figure(page, '.work')).toHaveAttribute('data-pose', 'shell');
      await expect(figure(page, '[data-box="header"]')).toHaveAttribute('data-pose', 'shell');
      await expect(figure(page, '.tree__foot')).toHaveAttribute('data-state', 'running');
      await page.screenshot({ path: `${DIR}/${skin}-chat-activo.png`, animations: 'disabled' });
    });

    test('la pestaña con contador deja leer la etiqueta y la activa no se recorta', async ({ page }) => {
      await openApp(page, { skin, stream: 'off', motion: 'none' });
      const label = page.locator('.tab[data-pending="true"] .tab__label').first();
      const { clientWidth, scrollWidth, text } = await label.evaluate((el) => ({ clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, text: el.textContent ?? '' }));
      expect(clientWidth).toBeGreaterThanOrEqual(Math.min(scrollWidth, 12 * 6.5));
      expect(text.length).toBeGreaterThan(0);
      const active = await page.locator('.tab[data-active="true"] .tab__label').evaluate((el) => el.clientWidth);
      expect(active).toBeGreaterThanOrEqual(12 * 6.5);
    });

    test('estados y poses de la mascota en Apariencia', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1300 });
      await openApp(page, { skin, view: 'appearance', motion: 'full' });
      await expect(page.locator('[data-mascot-state]')).toHaveCount(6);
      await expect(page.locator('[data-mascot-pose]')).toHaveCount(6);
      const states = await page.locator('[data-mascot-state] :is(.mascot, svg, .gm)').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));
      expect(states.sort()).toEqual(['error', 'idle', 'killed', 'ok', 'running', 'waiting']);
      await page.locator('section[aria-labelledby="mascot-title"]').screenshot({ path: `${DIR}/${skin}-mascotas.png`, animations: 'disabled' });
    });

    test('escena de pregunta a 1280x800: opciones y acciones completas, sin pegarse al borde', async ({ page }) => {
      await openApp(page, { skin, q: '1', stream: 'frozen', motion: 'none' });
      await expect(page.locator('.qform')).toBeVisible();
      const submit = page.getByRole('button', { name: 'Enviar respuestas' });
      await expect(submit).toBeInViewport({ ratio: 1 });
      const box = await submit.boundingBox();
      const dock = await page.locator('.chat__dock').boundingBox();
      expect(box && dock && dock.y + dock.height - (box.y + box.height) >= 6).toBe(true);
      await page.screenshot({ path: `${DIR}/${skin}-pregunta.png`, animations: 'disabled' });
    });
  });
}

test('sin movimiento no se superponen fotogramas de la mascota ASCII y no corre ninguna animación infinita', async ({ page }) => {
  for (const skin of ['crt', 'tui'] as Skin[]) {
    await openApp(page, { skin, stream: 'off', motion: 'none' });
    const visible = await page.locator('.tree__foot .mascot__f').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);
    expect(visible, skin).toBe(1);
  }
  for (const skin of ['aero', 'glass'] as Skin[]) {
    await openApp(page, { skin, stream: 'off', motion: 'none' });
    await expect(page.locator('.tree__foot :is(svg.am, .gm, svg.cm, svg.ca)')).toHaveAttribute('data-run', 'false');
  }
});

test('TUI: el robot sigue ROBOT.status (terminada = Completed, interrumpida = Killed)', async ({ page }) => {
  await openApp(page, { skin: 'tui', stream: 'off', motion: 'none' });
  await page.getByRole('button', { name: 'Conversaciones', exact: true }).click();
  await page.getByRole('button', { name: /migración de medios.*Cerrada/ }).click();
  await expect(page.locator('.tree__foot .mascot')).toContainText('[^_^]');
  await expect(page.locator('.tree__foot .mascot')).toContainText('✓');
  await page.locator('.sess', { hasText: 'formulario de contacto' }).click();
  await expect(page.locator('.tree__foot .mascot')).toContainText('[;_;]');
  await expect(page.locator('.tree__foot .mascot')).toContainText('■');
});
