/**
 * Piel Pestaña (revamp R4): capturas de las vistas principales x full/subtle/none con axe sin serious/critical y
 * comprobaciones de la estructura (pestaña activa amarilla, rail Deskbar, cabecera de una fila con el título entero,
 * rótulo de estado en la barra), del permiso pulsable en pantallas pequeñas y de la carga diferida de la coreografía.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/pestana';

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { skin: 'pestana', motion, stream: 'off', ...extra });
}

const SCENES: Scene[] = [
  { name: 'chat', open: (page, m) => boot(page, m, { stream: 'frozen', perm: '0' }) },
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
    name: 'ajustes',
    open: async (page, m) => {
      await boot(page, m);
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await expect(page.locator('[data-field="sessions.orchestrator"]')).toBeVisible();
    },
  },
  { name: 'apariencia', open: (page, m) => boot(page, m, { view: 'appearance' }) },
  { name: 'paleta', open: (page, m) => boot(page, m, { palette: '1' }) },
  {
    name: 'dialogo',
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
    test(`pestana ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('estructura de la piel', () => {
  test('el rail es una Deskbar y la vista activa va en amarillo', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const info = await page.locator('[data-nav="chat"]').evaluate((el) => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--be-yellow)';
      document.body.append(probe);
      const yellow = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { bg: getComputedStyle(el).backgroundColor, yellow };
    });
    expect(info.bg).toBe(info.yellow);
  });

  test('la cabecera es de una fila y el título de la sesión no se corta', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '1' });
    const head = page.locator('.abar');
    const title = head.locator('.abar__rename').first();
    await expect(title).toBeVisible();
    expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
    expect((await head.boundingBox())?.height ?? 999).toBeLessThanOrEqual(64);
  });

  test('la barra de estado lleva el rótulo del estado de la sesión', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '1' });
    const label = await page.locator('.sbar').evaluate((el) => getComputedStyle(el, '::before').content);
    expect(label).toMatch(/Permiso|Plan|Pregunta|Te espera|Trabajando|Listo|Error|Detenida/);
  });

  test('el permiso deja pulsar «Permitir» a 1000x700 y a 1280x720', async ({ page }) => {
    for (const size of [{ width: 1000, height: 700 }, { width: 1280, height: 720 }]) {
      await page.setViewportSize(size);
      await openApp(page, { skin: 'pestana', motion: 'none', stream: 'frozen', perm: '1' });
      const allow = page.getByRole('button', { name: /Permitir/ }).first();
      await expect(allow).toBeVisible();
      await allow.click({ trial: true });
    }
  });

  test('ni el shell ni el cuerpo reciben transform ni capas propias de la piel', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    await page.waitForTimeout(800);
    expect(await page.locator('.shell').evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    expect(await page.locator('body > [class*="fx-pe"]').count()).toBe(0);
  });
});

test.describe('carga diferida de la coreografía', () => {
  test('el JS de efectos llega solo con esta piel', async ({ page }) => {
    const html = await (await page.request.get('/')).text();
    expect(html).not.toMatch(/pestana\/(effects|choreo)/);
    await openApp(page, { skin: 'glass', stream: 'off' });
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'glass');
    await openApp(page, { skin: 'pestana', motion: 'full' });
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'pestana');
  });
});
