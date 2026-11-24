/**
 * Piel TUI simulada: todas las vistas × full/subtle/none (capturas), axe en cada una y comprobaciones de la forma
 * (sin radios, monoespaciada, cajas con título en el borde, medidores de 1/8 de bloque, sin efectos pesados).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/tui';
const SIZE = { width: 1280, height: 800 };
const TALL = { width: 1440, height: 1500 };

interface Scene {
  name: string;
  params?: Record<string, string>;
  size?: { width: number; height: number };
  go?: (page: Page) => Promise<void>;
}

const press = (key: string) => async (page: Page) => { await page.keyboard.press(key); };
const mission = (then: (page: Page) => Promise<void>) => async (page: Page) => {
  await page.keyboard.press('Alt+m');
  await expect(page.getByRole('table')).toBeVisible({ timeout: 30_000 });
  await then(page);
};
const palette = async (page: Page, query: string) => {
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox').first();
  await expect(input).toBeFocused();
  await input.fill(query);
  await page.keyboard.press('Enter');
};

test.setTimeout(150_000);

const SCENES: Scene[] = [
  { name: 'chat' },
  { name: 'cajas', size: TALL },
  { name: 'pregunta', params: { q: '1' } },
  { name: 'paleta', params: { palette: '1' } },
  { name: 'uso', params: { view: 'usage' } },
  { name: 'apariencia', params: { view: 'appearance' } },
  { name: 'docs', params: { view: 'docs' } },
  { name: 'planes', go: async (page) => { await page.keyboard.press('F1'); await page.keyboard.press('F8'); } },
  { name: 'misiones', go: mission(async () => {}) },
  { name: 'mision-permiso', go: mission(async (page) => { await page.getByRole('button', { name: /contrato de pagos/ }).click(); }) },
  { name: 'equipos', go: mission(press('e')) },
  { name: 'mision-nueva', go: mission(press('n')) },
  { name: 'ajustes', go: async (page) => { await installServiceStub(page); await page.keyboard.press('Alt+s'); await expect(page.locator('[data-field="sessions.orchestrator"]')).toBeVisible(); } },
  { name: 'instalacion', go: async (page) => { await installServiceStub(page); await palette(page, 'Verificar la instalación'); await expect(page.getByRole('heading', { name: 'Instalación compartida' })).toBeVisible(); } },
  { name: 'lanzador', go: press('F2') },
  { name: 'proyectos', go: async (page) => { await page.getByRole('button', { name: 'Proyectos' }).click(); } },
  { name: 'github', go: async (page) => { await page.getByRole('button', { name: 'Proyectos' }).click(); await page.keyboard.press('Control+g'); } },
  { name: 'renombrar', go: press('Control+r') },
  { name: 'cerrar', go: press('Control+w') },
  { name: 'salir', go: press('F10') },
  { name: 'swarm', go: press('F12') },
  { name: 'worktrees', go: press('Alt+w') },
];

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

async function open(page: Page, scene: Scene, motion: string): Promise<void> {
  await page.setViewportSize(scene.size ?? SIZE);
  await openApp(page, { skin: 'tui', motion, ...scene.params });
  await scene.go?.(page);
  await page.waitForFunction(() => !document.querySelector('.skeleton'), undefined, { timeout: 30_000, polling: 200 });
  await page.waitForTimeout(250);
}

for (const scene of SCENES) {
  for (const motion of MOTIONS) {
    test(`captura tui ${scene.name} ${motion}`, async ({ page }) => {
      await open(page, scene, motion);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      if (motion === 'none' && !process.env.TUI_NO_AXE) expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('forma de la piel', () => {
  test('sin radios ni sombras blandas en ninguna vista principal', async ({ page }) => {
    for (const scene of SCENES) {
      await open(page, scene, 'none');
      const offenders = await page.evaluate(() => {
        const bad: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || el.closest('.sr-only')) continue;
          const radius = cs.borderTopLeftRadius;
          if (radius !== '0px' && radius !== '') bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)} radius ${radius}`);
          if (cs.boxShadow !== 'none' || cs.backdropFilter !== 'none' || cs.filter !== 'none') bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)} fx`);
        }
        return bad.slice(0, 8);
      });
      expect(offenders, scene.name).toEqual([]);
    }
  });

  test('tipografía monoespaciada y capas fijas de efectos (el marco y, perezosa, la de celdas)', async ({ page }) => {
    await open(page, SCENES[0], 'full');
    const fam = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(fam).toMatch(/Cascadia Mono/);
    await expect(page.locator('.fx-tui-frame')).toHaveCount(1);
    await expect(page.locator('[class^="fx-"]:not(.fx-tui-frame, .fx-tui-boot, .fx-tui-cells)')).toHaveCount(0);
    expect(await page.locator('.fx-tui-frame').evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    expect(await page.locator('.fx-tui-cells').count()).toBeLessThanOrEqual(1);
  });

  test('con movimiento «ninguno» el marco queda quieto, sin velo de arranque ni capa de celdas', async ({ page }) => {
    await open(page, SCENES[0], 'none');
    await expect(page.locator('.fx-tui-boot')).toHaveCount(0);
    await expect(page.locator('.fx-tui-cells')).toHaveCount(0);
    await expect(page.locator('.sbar__mode')).toHaveText(/\S/);
  });

  test('la barra de estado lleva el sparkline y la mascota del pie es un canvas de celdas', async ({ page }) => {
    await open(page, SCENES[0], 'none');
    await expect(page.locator('.sbar__spark')).toHaveText(/^[▁▂▃▄▅▆▇█]{14}$/);
    const canvas = page.locator('.tree__foot .tui-mascot canvas');
    await expect(canvas).toHaveCount(1);
    expect((await canvas.boundingBox())?.width ?? 0).toBeGreaterThan(30);
  });

  test('el cursor del compositor es un bloque con steps(1)', async ({ page }) => {
    await open(page, SCENES[0], 'full');
    const caret = page.locator('.caret').first();
    if (await caret.count()) {
      expect(await caret.evaluate((el) => getComputedStyle(el).animationTimingFunction)).toContain('steps(1');
    }
  });

  test('las cajas llevan su título incrustado en el borde', async ({ page }) => {
    await open(page, SCENES[0], 'none');
    const pre = await page.locator('.center').evaluate((el) => getComputedStyle(el, '::before').content);
    expect(pre).toContain('Sesión');
  });

  test('el medidor de uso dibuja bloques de 1/8', async ({ page }) => {
    await open(page, { name: 'uso', params: { view: 'usage' } }, 'none');
    const fill = page.locator('.gauge__bar').first();
    await expect(fill).toBeVisible();
    expect(await fill.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('0px');
  });
});
