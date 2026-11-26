/**
 * Piel CRT naranja (Fase 9): capturas de todas las vistas x full/subtle/none, axe sin serious/critical,
 * comprobaciones de las capas de efecto (scanlines estáticas, flicker apagado, glow solo en acentos, mascota)
 * y de la carga diferida del JS/CSS de efectos.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/crt';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { skin: 'crt', motion, stream: 'off', ...extra });
}

async function settings(page: Page, motion: Motion, section: string): Promise<void> {
  await boot(page, motion);
  await installServiceStub(page);
  await page.keyboard.press('Alt+s');
  await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: section }).click();
}

const SCENES: Scene[] = [
  { name: 'chat', open: (page, m) => boot(page, m, { stream: 'frozen' }) },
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
      await settings(page, m, 'Claude');
      await page.locator('[data-field="claude.max_sessions"]').getByRole('textbox').fill('12');
      await expect(page.locator('[data-field="claude.max_sessions"]')).toContainText('Sin guardar');
    },
  },
  {
    name: 'ajustes-riesgo',
    open: async (page, m) => {
      await settings(page, m, 'Claude');
      await page.locator('[data-field="claude.permission_mode"]').getByRole('combobox').selectOption('bypassPermissions');
      await page.locator('[data-field="claude.permission_mode"]').getByRole('button', { name: 'Guardar' }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
    },
  },
  {
    name: 'instalacion',
    open: async (page, m) => {
      await settings(page, m, 'Instalación');
      await page.getByRole('button', { name: 'Aplicar los cambios…' }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
    },
  },
  {
    name: 'apariencia',
    open: async (page, m) => {
      await boot(page, m, { view: 'appearance' });
      await page.getByText('Grande', { exact: true }).click();
      await expect(page.getByText('Sin guardar: tamaño.')).toBeVisible();
    },
  },
  { name: 'paleta', open: (page, m) => boot(page, m, { palette: '1' }) },
  {
    name: 'proyectos',
    open: async (page, m) => {
      await boot(page, m);
      await page.getByRole('button', { name: 'Proyectos' }).click();
      await expect(page.getByRole('dialog', { name: 'Proyectos' })).toBeVisible();
    },
  },
  {
    name: 'lanzador',
    open: async (page, m) => {
      await boot(page, m);
      await page.getByRole('button', { name: 'Proyectos' }).click();
      await page.getByRole('dialog', { name: 'Proyectos' }).getByRole('option').first().click();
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
    test(`crt ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('escalas de pantalla', () => {
  for (const [scale, period] of [[1, '3px'], [1.5, '4px'], [2, '2px']] as const) {
    test(`el barrido a ${scale * 100} % usa un periodo de ${period} y no rompe el axe`, async ({ browser }) => {
      const context = await browser.newContext({ deviceScaleFactor: scale, viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      await openApp(page, { skin: 'crt', motion: 'none', stream: 'off' });
      const lines = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--scanlines'));
      expect(lines).toContain(` ${period}`);
      await page.screenshot({ path: `${DIR}/escala-${scale * 100}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
      await context.close();
    });
  }
});

test.describe('capas de efecto', () => {
  test('scanlines y viñeta en una sola capa estática, sin animación', async ({ page }) => {
    await boot(page, 'full');
    const scan = page.locator('.fx-crt-scan');
    await expect(scan).toHaveCount(1);
    const info = await scan.evaluate((el) => {
      const s = getComputedStyle(el);
      return { animation: s.animationName, pointer: s.pointerEvents, layers: s.backgroundImage.split('gradient(').length - 1 };
    });
    expect(info.animation).toBe('none');
    expect(info.pointer).toBe('none');
    expect(info.layers).toBeGreaterThanOrEqual(2);
  });

  test('el flicker corre solo con movimiento completo y foco, y es de 0,5 Hz como máximo', async ({ page }) => {
    await boot(page, 'full');
    const flicker = page.locator('.fx-crt-flicker');
    await expect(flicker).toHaveAttribute('data-on', 'true');
    const period = await flicker.evaluate((el) => parseFloat(getComputedStyle(el).animationDuration));
    expect(period).toBeGreaterThanOrEqual(2);
    for (const motion of ['subtle', 'none'] as const) {
      await boot(page, motion);
      await expect(page.locator('.fx-crt-flicker')).toHaveAttribute('data-on', 'false');
    }
  });

  test('sin foco el flicker se apaga', async ({ page }) => {
    await boot(page, 'full');
    await page.evaluate(() => {
      document.hasFocus = () => false;
      window.dispatchEvent(new Event('blur'));
    });
    await expect(page.locator('.fx-crt-flicker')).toHaveAttribute('data-on', 'false');
    await page.evaluate(() => {
      document.hasFocus = () => true;
      window.dispatchEvent(new Event('focus'));
    });
    await expect(page.locator('.fx-crt-flicker')).toHaveAttribute('data-on', 'true');
  });

  test('el glow se limita a acentos y cabeceras (el texto corriente no brilla)', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    const glowing = await page.evaluate(() => {
      const out = new Set<string>();
      for (const el of document.querySelectorAll('body *')) {
        if (getComputedStyle(el).textShadow !== 'none') out.add(el.className.toString().split(' ')[0] || el.tagName);
      }
      return [...out];
    });
    expect(glowing.length).toBeGreaterThan(0);
    const body = await page.locator('.msg__text').first().evaluate((el) => getComputedStyle(el).textShadow);
    expect(body).toBe('none');
  });

  test('el JS y el CSS de efectos llegan en diferido y solo con esta piel', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await openApp(page, { skin: 'glass', stream: 'off' });
    expect(requests.some((u) => /\/assets\/effects-.*\.(js|css)/.test(u) && /crt/i.test(u))).toBe(false);
    const html = await (await page.request.get('/')).text();
    expect(html).not.toMatch(/fx-crt|crt\/effects/);
    requests.length = 0;
    await openApp(page, { skin: 'crt', motion: 'full' });
    await expect(page.locator('.fx-crt-scan')).toHaveCount(1);
    expect(requests.some((u) => /\.js(\?|$)/.test(u) && u.includes('/assets/'))).toBe(true);
  });

  test('el rótulo de la caja central sigue a la vista y las barras llevan bloques', async ({ page }) => {
    const label = () => page.locator('.center').evaluate((el) => getComputedStyle(el, '::before').content);
    await boot(page, 'none', { view: 'usage' });
    expect(await label()).toContain('Uso');
    const fill = await page.locator('.gauge__fill').first().evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(fill).toContain('repeating-linear-gradient');
    // La vista de uso queda guardada (`atc.ui`): sin `view` explícito la recarga la restauraría.
    await boot(page, 'none', { view: 'chat' });
    expect(await label()).toContain('Sesión');
  });

  test('la mascota de canvas del terminal VT100 aparece en el árbol', async ({ page }) => {
    await boot(page, 'full');
    const mascot = page.locator('.mascot').first();
    await expect(mascot).toBeVisible();
    await expect(mascot).toHaveAttribute('data-kind', 'terminal');
    await expect(mascot.locator('canvas')).toBeVisible();
  });
});
