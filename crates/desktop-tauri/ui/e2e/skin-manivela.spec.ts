/**
 * Piel Manivela (R4 del revamp): capturas de las vistas principales x full/subtle/none, axe sin serious/critical y
 * comprobaciones de lo propio de la piel (sello de modo en la barra de estado, título de sesión sin recortar, etiquetas
 * de las regiones, icono de píxel y tecla invertida del riel, manivela atascada por el error, papel tramado y limpieza al
 * dejar la piel).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/manivela';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}, size = { width: 1280, height: 800 }): Promise<void> {
  await page.setViewportSize(size);
  await openApp(page, { skin: 'manivela', motion, stream: 'off', ...extra });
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
    test(`manivela ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('lo propio de la piel', () => {
  test('la barra de estado abre con el sello del modo de la sesión (data-st)', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const label = () => page.locator('[data-region="status"]').evaluate((el) => getComputedStyle(el, '::before').content.toLowerCase());
    expect(await page.locator('html').getAttribute('data-st')).toBe('trabajando');
    expect(await label()).toContain('trabajando');
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'permiso'));
    expect(await label()).toContain('permiso');
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'error'));
    expect(await label()).toContain('error');
    const seal = await page.locator('[data-region="status"]').evaluate((el) => {
      const s = getComputedStyle(el, '::before');
      return { bg: s.backgroundColor, fg: s.color };
    });
    expect(seal.bg).not.toBe(seal.fg);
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

  test('cada región lleva su etiqueta sobre el borde y el centro sigue a la vista', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const title = (region: string) => page.locator(`[data-region="${region}"]`).evaluate((el) => getComputedStyle(el, '::before').content);
    expect(await title('tree')).toContain('Sesiones');
    expect(await title('side')).toContain('Inspector');
    expect(await title('center')).toContain('Chat');
    await boot(page, 'none', { view: 'usage' });
    expect(await title('center')).toContain('Uso');
  });

  test('el riel usa iconos de píxel y la vista activa invierte las tintas', async ({ page }) => {
    await boot(page, 'none', { view: 'usage' });
    const mask = await page.locator('.rail__btn[data-nav="usage"]').evaluate((el) => {
      const s = getComputedStyle(el, '::before');
      return s.maskImage || s.webkitMaskImage;
    });
    expect(mask).toContain('data:image/svg+xml');
    const key = await page.locator('.rail__btn[aria-current="page"]').evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, fg: s.color };
    });
    expect(key.bg).toBe('rgb(21, 20, 14)');
    expect(key.fg).toBe('rgb(240, 228, 171)');
  });

  test('el papel tramado y la manivela se montan con la piel y se retiran al cambiar de piel', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    await expect(page.locator('canvas.fx-mn-wall')).toHaveCount(1);
    await expect(page.locator('.rail__foot .mn-crank')).toHaveCount(1);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForTimeout(500);
    await openApp(page, { skin: 'glass', motion: 'full', stream: 'off' });
    await expect(page.locator('canvas.fx-mn-wall')).toHaveCount(0);
    await expect(page.locator('.mn-crank')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ic-chat'))).toBe('');
    expect(errors).toEqual([]);
  });

  test('la manivela se atasca con el error y gira con el teclado en reposo', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const crank = page.locator('.mn-crank');
    await crank.focus();
    await page.keyboard.press('ArrowRight');
    expect(await crank.locator('.mn-crank__arm').evaluate((el) => (el as HTMLElement).style.transform)).toBe('rotate(30deg)');
    await page.evaluate(() => document.documentElement.setAttribute('data-st', 'error'));
    await expect(crank).toHaveClass(/is-jam/);
    await page.keyboard.press('ArrowRight');
    expect(await crank.locator('.mn-crank__arm').evaluate((el) => (el as HTMLElement).style.transform)).toBe('rotate(30deg)');
  });

  test('con movimiento reducido la coreografía no deja estilos en línea sobre las regiones', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '1' });
    await page.waitForTimeout(600);
    const inline = await page.locator('[data-region]').evaluateAll((els) => els.filter((el) => (el as HTMLElement).style.transform !== '').length);
    expect(inline).toBe(0);
  });
});
