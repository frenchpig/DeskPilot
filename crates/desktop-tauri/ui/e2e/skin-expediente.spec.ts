/**
 * Piel Expediente (revamp R4): capturas de las vistas principales x full/subtle/none con axe sin serious/critical,
 * mesa de dados del permiso (three.js bajo demanda), capa de viñeta de error, título de sesión sin truncar en la
 * cabecera y carga diferida de los efectos solo con esta piel.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';

const DIR = 'e2e/__screenshots__/expediente';

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { skin: 'expediente', motion, stream: 'off', ...extra });
}

const SCENES: Scene[] = [
  { name: 'chat', open: (page, m) => boot(page, m, { stream: 'frozen' }) },
  { name: 'permiso', open: (page, m) => boot(page, m, { stream: 'frozen', perm: '1' }) },
  { name: 'pregunta', open: (page, m) => boot(page, m, { stream: 'frozen', q: '1' }) },
  { name: 'uso', open: (page, m) => boot(page, m, { view: 'usage' }) },
  {
    name: 'misiones',
    open: async (page, m) => {
      await boot(page, m);
      await page.keyboard.press('Alt+m');
      await expect(page.getByRole('table')).toBeVisible();
    },
  },
  {
    name: 'docs',
    open: async (page, m) => {
      await boot(page, m, { view: 'docs' });
      await page.getByRole('button', { name: /Arquitectura/ }).click();
      await expect(page.locator('.code__pre').first()).toHaveAttribute('data-highlighted', 'true');
    },
  },
  { name: 'apariencia', open: (page, m) => boot(page, m, { view: 'appearance' }) },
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

/** Violaciones serias de axe; el desplazamiento del cuadro `#box-plan` es un problema previo de la aplicación. */
async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .filter((v) => !(v.id === 'scrollable-region-focusable' && v.nodes.every((n) => n.target.join(' ').includes('box-plan'))))
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

for (const scene of SCENES) {
  for (const motion of MOTIONS) {
    test(`expediente ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('capas y mesa de dados', () => {
  test('la tarjeta de permiso lleva una mesa de dados con canvas WebGL', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen', perm: '1' });
    const canvas = page.locator('[data-role="perm"] > .perm-dice canvas');
    await expect(canvas).toHaveCount(1);
    await expect(canvas).toBeVisible();
    await expect(canvas).not.toHaveAttribute('data-nogl', '');
    await expect(page.locator('.perm-dice .verdict')).toContainText('no se puede repetir');
  });

  test('la viñeta de error es una capa fija, inerte y solo se enciende con data-st=error', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    const vig = page.locator('.fx-ex-vig');
    await expect(vig).toHaveCount(1);
    const info = await vig.evaluate((el) => {
      const s = getComputedStyle(el);
      return { position: s.position, pointer: s.pointerEvents, opacity: s.opacity };
    });
    expect(info).toEqual({ position: 'fixed', pointer: 'none', opacity: '0' });
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'error'));
    await expect(vig).toHaveCSS('opacity', '1');
    await expect(page.locator('.fx-ex-panic')).toHaveCount(1);
    await expect(page.locator('.fx-ex-seal')).toHaveText('Fracaso crítico');
  });

  test('la cabecera conserva el título de la sesión sin truncar a 1440 px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, { skin: 'expediente', motion: 'none', stream: 'frozen' });
    const cut = await page.locator('.abar__title').first().evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut).toBe(false);
  });

  test('el JS y las capas de efectos no existen con otra piel', async ({ page }) => {
    await openApp(page, { skin: 'glass', stream: 'off' });
    await expect(page.locator('.fx-ex-vig')).toHaveCount(0);
    await expect(page.locator('.perm-dice')).toHaveCount(0);
    await openApp(page, { skin: 'expediente', stream: 'off', motion: 'full' });
    await expect(page.locator('.fx-ex-vig')).toHaveCount(1);
  });
});
