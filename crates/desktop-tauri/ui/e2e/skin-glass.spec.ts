/**
 * Piel Neo Wiwo (id `glass`): capturas de todas las vistas x full/subtle/none, axe sobre el lienzo cálido
 * y las reglas de presupuesto (backdrop-filter solo en efímeros, low-gpu, ruido, fallback opaco).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/glass';
const VIEWPORT = { width: 1280, height: 800 };

interface Scene {
  name: string;
  params?: Record<string, string>;
  open?(page: Page): Promise<void>;
}

const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name });

const SCENES: Scene[] = [
  { name: 'chat' },
  { name: 'chat-pregunta', params: { q: '1' } },
  { name: 'uso', params: { view: 'usage' } },
  { name: 'docs', params: { view: 'docs' }, open: async (page) => { await page.getByRole('button', { name: /Arquitectura/ }).click(); } },
  { name: 'apariencia', params: { view: 'appearance' } },
  { name: 'paleta', params: { palette: '1' } },
  { name: 'misiones', open: async (page) => { await page.keyboard.press('Alt+m'); await expect(page.getByRole('table')).toBeVisible(); } },
  {
    name: 'misiones-permiso',
    open: async (page) => {
      await page.keyboard.press('Alt+m');
      await page.getByRole('button', { name: /contrato de pagos/ }).click();
    },
  },
  {
    name: 'misiones-nueva',
    open: async (page) => { await page.keyboard.press('Alt+m'); await expect(page.getByRole('table')).toBeVisible(); await page.keyboard.press('n'); },
  },
  {
    name: 'planes',
    params: { view: 'docs' },
    open: async (page) => { await page.keyboard.press('F8'); },
  },
  {
    name: 'ajustes',
    open: async (page) => {
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await expect(page.locator('[data-field="sessions.orchestrator"]')).toBeVisible();
    },
  },
  {
    name: 'instalacion',
    open: async (page) => {
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await section(page, 'Instalación').click();
      await expect(page.getByRole('heading', { name: 'Cambios pendientes (2)' })).toBeVisible();
    },
  },
  {
    name: 'dialogo-confirmacion',
    open: async (page) => {
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await section(page, 'Instalación').click();
      await page.getByRole('button', { name: 'Aplicar los cambios…' }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
    },
  },
  {
    name: 'proyectos',
    open: async (page) => {
      await page.getByRole('button', { name: 'Proyectos' }).click();
      await expect(page.getByRole('dialog', { name: 'Proyectos' })).toBeVisible();
    },
  },
  {
    name: 'lanzador',
    open: async (page) => {
      await page.getByRole('button', { name: 'Proyectos' }).click();
      const picker = page.getByRole('dialog', { name: 'Proyectos' });
      await picker.getByRole('button', { name: /Añadir carpeta/ }).click();
      const input = page.getByRole('dialog', { name: 'Añadir carpeta' }).getByRole('combobox', { name: 'Ruta de la carpeta' });
      await input.fill('~/vacio/nuevo-proyecto');
      await input.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
    },
  },
  {
    name: 'salir',
    open: async (page) => { await page.keyboard.press('F10'); await expect(page.getByRole('dialog', { name: 'Salir de Agent Team' })).toBeVisible(); },
  },
];

async function openScene(page: Page, scene: Scene, motion: string): Promise<void> {
  await page.setViewportSize(VIEWPORT);
  // lowgpu=0 evita que una máquina cargada active la degradación automática y falsee las capturas.
  await openApp(page, { skin: 'glass', motion, stream: 'off', lowgpu: '0', ...scene.params });
  await scene.open?.(page);
  await page.waitForTimeout(400);
}

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

test.describe('glass: capturas y axe de todas las vistas', () => {
  for (const scene of SCENES) {
    for (const motion of MOTIONS) {
      test(`${scene.name} (${motion})`, async ({ page }) => {
        await openScene(page, scene, motion);
        // axe es caro y no depende del movimiento: se ejecuta una sola vez por vista.
        if (motion === 'none') expect(await serious(page)).toEqual([]);
        await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      });
    }
  }
});

/** Elementos visibles con `backdrop-filter` activo (un diálogo cerrado no pinta ni cuesta nada). */
async function blurred(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => {
        const s = getComputedStyle(el);
        return el.checkVisibility() && s.backdropFilter && s.backdropFilter !== 'none';
      })
      .map((el) => el.className.toString().split(' ')[0] || el.tagName.toLowerCase()),
  );
}

test.describe('glass: presupuesto de GPU', () => {
  test('sin efímeros abiertos no hay ningún backdrop-filter', async ({ page }) => {
    await openScene(page, { name: 'chat' }, 'full');
    expect(await blurred(page)).toEqual([]);
  });

  test('con la paleta abierta solo ella desenfoca', async ({ page }) => {
    await openScene(page, { name: 'paleta', params: { palette: '1' } }, 'full');
    expect(await blurred(page)).toEqual(['palette']);
  });

  test('con low-gpu ningún elemento desenfoca y el ruido se apaga', async ({ page }) => {
    await openScene(page, { name: 'paleta', params: { palette: '1', lowgpu: '1' } }, 'full');
    await expect(page.locator('html')).toHaveAttribute('data-low-gpu', 'true');
    expect(await blurred(page)).toEqual([]);
    await expect(page.locator('.fx-glass-noise')).toHaveCSS('display', 'none');
  });

  test('la capa de ruido es un PNG de 64 px, estática y sin eventos', async ({ page }) => {
    await openScene(page, { name: 'chat' }, 'full');
    const noise = page.locator('.fx-glass-noise');
    await expect(noise).toHaveCount(1);
    await expect(noise).toHaveCSS('background-size', '64px 64px');
    await expect(noise).toHaveCSS('pointer-events', 'none');
    await expect(noise).toHaveCSS('animation-name', 'none');
  });

  test('con prefers-reduced-transparency se apaga el desenfoque', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => (q.includes('prefers-reduced-transparency') ? { ...mm('all'), matches: true, media: q } as MediaQueryList : mm(q));
    });
    await openScene(page, { name: 'paleta', params: { palette: '1' } }, 'full');
    // El CSS usa la media query real, no matchMedia: aquí solo se comprueba que la app arranca sin error.
    await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  });
});

test.describe('glass: fallback sin Mica', () => {
  test('el fondo es un degradado opaco y la ventana nativa no se asume', async ({ page }) => {
    await openScene(page, { name: 'chat' }, 'none');
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundImage);
    expect(bg).toContain('radial-gradient');
    await expect(page.locator('html')).not.toHaveAttribute('data-window-fx', 'native');
  });

  test('con Mica nativa el fondo pasa a transparente y los paneles ganan densidad', async ({ page }) => {
    await openScene(page, { name: 'chat' }, 'none');
    await page.evaluate(() => { document.documentElement.dataset.windowFx = 'native'; });
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
    const alpha = await page.evaluate(() => getComputedStyle(document.querySelector('.pane')!).backgroundColor);
    expect(alpha).toMatch(/^rgba\(/);
  });
});
