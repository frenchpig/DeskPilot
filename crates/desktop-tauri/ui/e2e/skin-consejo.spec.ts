/**
 * Piel Consejo (R4 del revamp): capturas de las vistas principales x full/subtle/none, axe sin serious/critical y
 * comprobaciones de lo propio de la piel (sello de estado en la barra, título de sesión sin recortar, rótulos de las regiones,
 * diario municipal con titular por estado y ciudad, capa del terremoto y coreografía que no deja capas con movimiento reducido).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/consejo';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}, size = { width: 1280, height: 800 }): Promise<void> {
  await page.setViewportSize(size);
  await openApp(page, { skin: 'consejo', motion, stream: 'off', ...extra });
}

const SCENES: Scene[] = [
  { name: 'chat', open: (page, m) => boot(page, m, { stream: 'frozen' }) },
  { name: 'chat-permiso', open: (page, m) => boot(page, m, { stream: 'frozen', perm: '1' }) },
  { name: 'chat-pregunta', open: (page, m) => boot(page, m, { stream: 'frozen', q: '1' }) },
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
  {
    name: 'planes',
    open: async (page, m) => {
      await boot(page, m);
      await page.keyboard.press('Alt+3');
      await installServiceStub(page, { ownPlan: OWN });
      await page.keyboard.press('F8');
      await expect(page.getByRole('region', { name: 'Visor de plan' }).getByRole('heading', { name: 'Plan de esta sesión' })).toBeVisible();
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
    test(`consejo ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('lo propio de la piel', () => {
  test('la barra de estado abre con el sello del estado de la sesión (data-st)', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const label = () => page.locator('[data-region="status"]').evaluate((el) => getComputedStyle(el, '::before').content);
    expect(await page.locator('html').getAttribute('data-st')).toBe('trabajando');
    expect(await label()).toContain('TRABAJANDO');
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'permiso'));
    expect(await label()).toContain('PERMISO');
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'error'));
    expect(await label()).toContain('ERROR');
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

  test('cada región lleva su barra de título y el centro sigue a la vista', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const title = (region: string) => page.locator(`[data-region="${region}"]`).evaluate((el) => getComputedStyle(el, '::after').content);
    expect(await title('rail')).toContain('Vistas');
    expect(await title('tree')).toContain('Sesiones');
    expect(await title('side')).toContain('Inspector');
    expect(await title('center')).toContain('Chat');
    await boot(page, 'none', { view: 'usage' });
    expect(await title('center')).toContain('Uso');
  });

  test('el diario municipal muestra titular, cintillo y ciudad solo en el chat y se retira con la piel', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const paper = page.locator('.fx-cn-paper');
    await expect(paper).toBeVisible();
    await expect(paper).toHaveAttribute('aria-hidden', 'true');
    await expect(paper.locator('.fx-cn-paper__hl')).toContainText('OBRAS EN MARCHA');
    await expect(paper.locator('.fx-cn-paper__tick')).toContainText('subagentes');
    await expect(paper.locator('canvas')).toBeVisible();
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'error'));
    await expect(paper.locator('.fx-cn-paper__hl')).toContainText('DESASTRE');
    await boot(page, 'none', { view: 'usage' });
    await expect(page.locator('.fx-cn-paper')).toBeHidden();
    await openApp(page, { skin: 'glass', motion: 'none', stream: 'off' });
    await expect(page.locator('.fx-cn-paper')).toHaveCount(0);
    await expect(page.locator('.fx-cn-quake')).toHaveCount(0);
  });

  test('el cintillo del diario solo corre con movimiento completo', async ({ page }) => {
    const anim = () => page.locator('.fx-cn-paper__tick > span').evaluate((el) => getComputedStyle(el).animationName);
    await boot(page, 'full', { stream: 'frozen', perm: '0' });
    expect(await anim()).toBe('cn-tick');
    await boot(page, 'subtle', { stream: 'frozen', perm: '0' });
    expect(await anim()).toBe('none');
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    expect(await anim()).toBe('none');
  });

  test('el terremoto vive en una capa fija aparte y nunca mueve .shell', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen', perm: '0' });
    const quake = page.locator('.fx-cn-quake');
    await expect(quake).toHaveCount(1);
    const css = await quake.evaluate((el) => {
      const s = getComputedStyle(el);
      return { position: s.position, opacity: s.opacity, events: s.pointerEvents };
    });
    expect(css).toEqual({ position: 'fixed', opacity: '0', events: 'none' });
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'error'));
    await page.waitForTimeout(600);
    expect(await page.locator('.shell').evaluate((el) => (el as HTMLElement).style.transform)).toBe('');
  });

  test('con movimiento reducido la coreografía no deja estilos en línea sobre las regiones', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '1' });
    await page.waitForTimeout(600);
    const inline = await page.locator('[data-region]').evaluateAll((els) => els.filter((el) => (el as HTMLElement).style.transform !== '').length);
    expect(inline).toBe(0);
  });

  test('la capa de efectos se monta con la piel y se retira al cambiar de piel sin errores', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'consejo');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForTimeout(800);
    await openApp(page, { skin: 'glass', motion: 'full', stream: 'off' });
    await expect(page.locator('.fx-cn-quake')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
