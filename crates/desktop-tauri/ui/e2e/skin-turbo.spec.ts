/**
 * Piel Turbo Azul (R4 del revamp): capturas de las vistas principales x full/subtle/none, axe sin serious/critical y
 * comprobaciones de lo propio de la piel (barra de menú y de teclas F reales, chip del estado, título de sesión sin
 * recortar, rótulos de las ventanas, efectos que se retiran con la piel y coreografía que no deja estilos en línea).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/turbo';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}, size = { width: 1280, height: 800 }): Promise<void> {
  await page.setViewportSize(size);
  await openApp(page, { skin: 'turbo', motion, stream: 'off', ...extra });
  await expect(page.locator('.fx-tb-menu')).toBeVisible();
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
    test(`turbo ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('lo propio de la piel', () => {
  test('la barra de menú es real: abre el desplegable, ejecuta el comando y cierra con Esc', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const buttons = page.locator('.fx-tb-menu .fx-tb-mb');
    await expect(buttons).toHaveCount(7);
    const drop = page.locator('.fx-tb-drop');
    await expect(drop).toBeHidden();
    await page.locator('[data-mb="archivo"]').click();
    await expect(drop).toBeVisible();
    await expect(drop.getByRole('menuitem', { name: /Nueva sesión/ })).toContainText('F2');
    await page.keyboard.press('Escape');
    await expect(drop).toBeHidden();
    await page.locator('[data-mb="archivo"]').click();
    await drop.getByRole('menuitem', { name: /Nueva sesión/ }).click();
    await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
    await expect(drop).toBeHidden();
  });

  test('el rótulo estático de respaldo se apaga cuando monta la barra real', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const display = (sel: string) => page.locator(sel).evaluate((el) => getComputedStyle(el, '::before').display);
    expect(await display('.shell')).toBe('none');
    expect(await display('.sbar')).toBe('none');
  });

  test('las teclas F de la barra de estado ejecutan los mismos comandos que el teclado', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' }, { width: 1920, height: 1000 });
    await expect(page.locator('.fx-tb-fk')).toHaveCount(10);
    await page.locator('.fx-tb-fk[data-fk="F2"]').click();
    await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
  });

  test('el chip de la barra sigue el estado de la sesión y lleva cronómetro', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' }, { width: 1920, height: 1000 });
    const chip = page.locator('.fx-tb-chip');
    await expect(chip).toHaveText(/^TRABAJANDO \d+:\d{2}$/);
    await page.evaluate(() => document.documentElement.setAttribute('data-mood', 'error'));
    await expect(chip).toHaveText(/^ERROR \d+:\d{2}$/);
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

  test('cada ventana lleva su título sobre el marco y el centro sigue a la vista', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const title = (region: string) => page.locator(`[data-region="${region}"]`).evaluate((el) => getComputedStyle(el, '::after').content);
    expect(await title('tree')).toContain('Explorador');
    expect(await title('center')).toContain('Sesión');
  });

  test('con movimiento reducido la coreografía no deja capas ni estilos en línea sobre las regiones', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '1' });
    await page.waitForTimeout(600);
    const inline = await page.locator('[data-region]').evaluateAll((els) => els.filter((el) => (el as HTMLElement).style.transform !== '').length);
    expect(inline).toBe(0);
    expect(await page.locator('.fx-tb-flash').evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  });

  test('con movimiento completo el arranque termina sin dejar estilos en línea', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    await page.waitForTimeout(1500);
    const inline = await page.locator('[data-region] *').evaluateAll((els) => els.filter((el) => (el as HTMLElement).style.opacity !== '' && (el as HTMLElement).style.opacity !== '1').length);
    expect(inline).toBe(0);
  });

  test('los efectos se montan con la piel y se retiran al cambiar de piel, sin errores', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page, 'full', { stream: 'frozen' });
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'turbo');
    await expect(page.locator('.fx-tb-flash')).toHaveCount(1);
    await expect(page.locator('.fx-tb-fkeys')).toHaveCount(1);
    await openApp(page, { skin: 'glass', motion: 'none', stream: 'off' });
    await expect(page.locator('.fx-tb-menu')).toHaveCount(0);
    await expect(page.locator('.fx-tb-fkeys')).toHaveCount(0);
    await expect(page.locator('.fx-tb-flash')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
