/**
 * Piel Goo (R4 del revamp): capturas de las vistas principales x full/subtle/none, axe sin serious/critical y comprobaciones
 * de lo propio de la piel (piedra procedural, perla del árbol, sello de estado en la barra, título de sesión sin recortar y
 * capas que se retiran al cambiar de piel).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/goo';

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}, size = { width: 1280, height: 800 }): Promise<void> {
  await page.setViewportSize(size);
  await openApp(page, { skin: 'goo', motion, stream: 'off', ...extra });
}

const SCENES: Scene[] = [
  { name: 'chat', open: (page, m) => boot(page, m, { stream: 'frozen' }) },
  { name: 'chat-permiso', open: (page, m) => boot(page, m, { stream: 'frozen', perm: '1' }) },
  { name: 'chat-pregunta', open: (page, m) => boot(page, m, { stream: 'frozen', q: '1' }) },
  { name: 'uso', open: (page, m) => boot(page, m, { view: 'usage' }) },
  {
    name: 'ajustes',
    open: async (page, m) => {
      await boot(page, m);
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await expect(page.locator('[data-field="sessions.orchestrator"]')).toBeVisible();
    },
  },
  { name: 'paleta', open: (page, m) => boot(page, m, { palette: '1' }) },
  {
    name: 'lanzador',
    open: async (page, m) => {
      await boot(page, m);
      await page.keyboard.press('F2');
      await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
    },
  },
];

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

for (const scene of SCENES) {
  for (const motion of MOTIONS) {
    test(`goo ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('lo propio de la piel', () => {
  test('publica la piedra procedural en la raíz y la retira al cambiar de piel', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const stone = () => page.locator('html').evaluate((el) => ['--stone', '--stone-deep', '--stone-lift'].map((v) => el.style.getPropertyValue(v).startsWith('url(')));
    expect(await stone()).toEqual([true, true, true]);
    await openApp(page, { skin: 'glass', motion: 'none', stream: 'off' });
    expect(await stone()).toEqual([false, false, false]);
  });

  test('la barra lleva el sello del estado de la sesión, medidor y reloj', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const mode = page.locator('.sbar__mode');
    await expect(mode).toHaveText('Trabajando');
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'permiso'));
    await expect(mode).toHaveText('Permiso');
    await expect(page.locator('.sbar__spark i')).toHaveCount(14);
    await expect(page.locator('.sbar__clock')).toHaveText(/\d/);
  });

  test('la perla del árbol acompaña a la sesión activa', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const bead = page.locator('.fx-goo-bead');
    await expect(bead).toHaveCount(1);
    await expect(bead).toHaveAttribute('data-on', 'true');
    const box = await bead.boundingBox();
    const row = await page.locator('.sess[aria-current="true"]').first().boundingBox();
    expect(box).not.toBeNull();
    expect(row).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(row!.y - 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(row!.y + row!.height + 1);
  });

  for (const width of [1000, 1280, 1440]) {
    test(`el título de sesión de la cabecera no se recorta a ${width} px`, async ({ page }) => {
      await boot(page, 'none', { stream: 'frozen' }, { width, height: 800 });
      const title = page.locator('.abar__rename').first();
      const fits = await title.evaluate((el) => {
        const own = el.getBoundingClientRect();
        const bar = el.closest('.abar')?.getBoundingClientRect();
        return { clipped: el.scrollWidth > el.clientWidth + 1, inside: !!bar && own.right <= bar.right + 1 };
      });
      expect(fits.clipped).toBe(false);
      expect(fits.inside).toBe(true);
    });
  }

  test('con movimiento reducido no quedan estilos en línea de la coreografía sobre las regiones', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '1' });
    await page.waitForTimeout(600);
    const inline = await page.locator('[data-region]').evaluateAll((els) => els.filter((el) => (el as HTMLElement).style.transform !== '').length);
    expect(inline).toBe(0);
  });

  test('las capas de efectos se montan con la piel y se retiran al cambiarla, sin errores', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page, 'full', { stream: 'frozen' });
    await expect(page.locator('.fx-goo-lens')).toHaveCount(1);
    await page.waitForTimeout(600);
    await openApp(page, { skin: 'glass', motion: 'full', stream: 'off' });
    await expect(page.locator('[class*="fx-goo"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
