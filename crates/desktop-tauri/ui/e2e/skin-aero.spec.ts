/**
 * Piel Frutiger Aero (Fase 9): capturas de todas las vistas x 3 niveles de movimiento, axe con las burbujas
 * en marcha, comportamiento de las burbujas (≤24, solo CSS, pausa por nivel/foco/inactividad) y reposo sin
 * trabajo del hilo principal.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PANELS_FULL, WORKTREES_TEXT, FLOWS_TEXT } from '../src/features/panels/fixtures.ts';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const SHOTS = 'e2e/__screenshots__/aero';

/** Paneles y uso del servicio simulado con reinicios relativos al reloj real (los del simulado caducan). */
async function seedPanels(page: Page): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const panels = { ...(PANELS_FULL as object), rate_limit: { five_hour: { utilization: 0.472, resets_at: now + 9000 }, seven_day: { utilization: 0.813, resets_at: now + 259_200 }, updated_at: now } };
  const usage = {
    now,
    agents: [
      { id: 'claude', name: 'Claude Code', five_hour: { utilization: 0.472, resets_at: now + 9000 }, seven_day: { utilization: 0.813, resets_at: now + 259_200 }, context: { used: 138_240, window: 200_000 } },
      { id: 'codex', name: 'Codex', five_hour: { utilization: 0.18, resets_at: now + 14_400 }, seven_day: { utilization: 0.96, resets_at: now + 86_400 }, context: { used: 20_000, window: 258_400 } },
      { id: 'cursor', name: 'Cursor', context: { used: 0, window: 0 } },
    ],
  };
  await page.addInitScript(({ panels: p, usage: u, texts }) => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { panels: unknown }>; dispatch: (cmd: string, args: Record<string, unknown>) => unknown }) => {
        mock = m;
        const s1 = m.data.get('s1');
        if (s1) s1.panels = p;
        const original = m.dispatch.bind(m);
        m.dispatch = (cmd, args) => {
          if (cmd === 'session_panel') return { content: texts[args.panel as 'worktrees' | 'flows'] };
          return cmd === 'usage_get' ? u : original(cmd, args);
        };
      },
    });
  }, { panels, usage, texts: { worktrees: WORKTREES_TEXT, flows: FLOWS_TEXT } });
}

interface Scene {
  name: string;
  params?: Record<string, string>;
  /** Pasos posteriores a abrir la app; deja la vista lista para capturar. */
  run?: (page: Page) => Promise<void>;
  /** Selector a capturar en lugar de la página completa. */
  clip?: string;
  size?: { width: number; height: number };
}

const SCENES: Scene[] = [
  { name: 'chat' },
  { name: 'chat-pregunta', params: { q: '1' } },
  { name: 'chat-14-cajas', clip: '.side', size: { width: 1280, height: 2900 } },
  { name: 'uso', params: { view: 'usage' } },
  { name: 'docs', params: { view: 'docs' } },
  { name: 'apariencia', params: { view: 'appearance' } },
  { name: 'paleta', params: { palette: '1' } },
  { name: 'misiones', params: { stream: 'off' }, run: async (p) => { await p.keyboard.press('Alt+m'); await expect(p.getByRole('table')).toBeVisible(); } },
  {
    name: 'ajustes',
    params: { stream: 'off' },
    run: async (p) => {
      await installServiceStub(p);
      await p.keyboard.press('Alt+s');
      await expect(p.locator('[data-field="sessions.orchestrator"]')).toBeVisible();
    },
  },
  {
    name: 'ajustes-instalacion',
    params: { stream: 'off' },
    run: async (p) => {
      await installServiceStub(p);
      await p.keyboard.press('Alt+s');
      await p.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: 'Instalación' }).click();
      await expect(p.getByRole('heading', { name: /Cambios pendientes/ })).toBeVisible();
    },
  },
  {
    name: 'planes',
    params: { stream: 'off' },
    run: async (p) => {
      await p.keyboard.press('Alt+3');
      await installServiceStub(p, { ownPlan: { session: 's3', markdown: '# Plan de esta sesión\n\n- [ ] Paso uno\n- [ ] Paso dos', path: null } });
      await p.keyboard.press('F8');
      await expect(p.getByRole('button', { name: 'Planes' })).toHaveAttribute('aria-pressed', 'true');
    },
  },
  { name: 'lanzador', run: async (p) => { await p.keyboard.press('F2'); await expect(p.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible(); } },
  { name: 'dialogo-renombrar', run: async (p) => { await p.keyboard.press('Control+r'); await expect(p.getByRole('dialog')).toBeVisible(); } },
];

async function openScene(page: Page, scene: Scene, motion: Motion): Promise<void> {
  await seedPanels(page);
  await page.setViewportSize(scene.size ?? { width: 1280, height: 800 });
  await openApp(page, { skin: 'aero', motion, ...scene.params });
  await scene.run?.(page);
  await page.waitForTimeout(200);
}

for (const scene of SCENES) {
  for (const motion of MOTIONS) {
    test(`captura aero ${scene.name} (${motion})`, async ({ page }) => {
      await openScene(page, scene, motion);
      const path = `${SHOTS}/${scene.name}-${motion}.png`;
      if (scene.clip) await page.locator(scene.clip).screenshot({ path, animations: 'disabled' });
      else await page.screenshot({ path, animations: 'disabled' });
    });
  }

  test(`axe aero ${scene.name} (burbujas en marcha)`, async ({ page }) => {
    await openScene(page, scene, 'full');
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}

test.describe('burbujas', () => {
  const host = (page: Page) => page.locator('.fx-aero-bubbles');
  const playing = (page: Page) =>
    page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a as CSSAnimation).animationName === 'aero-rise').length);

  test('un único contenedor con ≤24 burbujas CSS y ningún canvas', async ({ page }) => {
    await openApp(page, { skin: 'aero', motion: 'full' });
    await expect(host(page)).toHaveCount(1);
    expect(await host(page).locator('> i').count()).toBeLessThanOrEqual(24);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await playing(page)).toBeGreaterThan(0);
  });

  test('quedan quietas en subtle y none, y sin foco', async ({ page }) => {
    for (const motion of ['subtle', 'none'] as const) {
      await openApp(page, { skin: 'aero', motion });
      await expect(host(page)).toHaveAttribute('data-run', 'false');
      expect(await playing(page)).toBe(0);
    }
    await openApp(page, { skin: 'aero', motion: 'full' });
    await expect(host(page)).toHaveAttribute('data-run', 'true');
    const setHidden = (hidden: boolean) =>
      page.evaluate((h) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    await setHidden(true);
    await expect(host(page)).toHaveAttribute('data-run', 'false');
    await setHidden(false);
    await expect(host(page)).toHaveAttribute('data-run', 'true');
  });

  test('se detienen a los 10 s sin interacción y despiertan con el teclado', async ({ page }) => {
    await openApp(page, { skin: 'aero', motion: 'full' });
    await expect(host(page)).toHaveAttribute('data-run', 'true');
    await expect(host(page)).toHaveAttribute('data-run', 'false', { timeout: 13_000 });
    expect(await playing(page)).toBe(0);
    await page.keyboard.press('Shift');
    await expect(host(page)).toHaveAttribute('data-run', 'true');
  });

  /**
   * Las burbujas viven en el compositor: con ellas en marcha y la app en reposo el hilo principal no
   * recalcula estilos ni maquetas (la causa de los Long Animation Frames del canvas anterior). Se mide el
   * trabajo del hilo principal y no los LoAF, que con la máquina cargada dan falsos positivos de ~51 ms.
   */
  test('en reposo con las burbujas en marcha el hilo principal no trabaja', async ({ page }) => {
    await openApp(page, { skin: 'aero', motion: 'full', stream: 'off' });
    // Reposo de verdad: una sesión inactiva (la píldora de actividad de una con trabajo o permiso pendiente cuenta segundos).
    await page.locator('.sess', { hasText: 'revisión del servicio' }).click();
    await expect(page.locator('.act')).toHaveCount(0);
    await expect(host(page)).toHaveAttribute('data-run', 'true');
    expect(await playing(page)).toBeGreaterThanOrEqual(24);
    await page.waitForTimeout(2500);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const before = await metrics();
    await page.waitForTimeout(4000);
    const after = await metrics();
    expect(after.RecalcStyleCount - before.RecalcStyleCount).toBe(0);
    expect(after.LayoutCount - before.LayoutCount).toBe(0);
    expect(after.ScriptDuration - before.ScriptDuration).toBeLessThan(0.05);
  });
});
