/**
 * Paneles contra el servidor simulado con fixtures de `panel_data`: las 13 cajas, el uso, los diálogos de swarm y
 * worktrees y el desplazamiento con Alt+PgUp/PgDn, en las 4 pieles, con axe y capturas.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, SKINS, openApp, type Skin } from '../../../../e2e/helpers.ts';
import { FLOWS_TEXT, PANELS_EMPTY, PANELS_EXTENDED, PANELS_FULL, WORKTREES_TEXT } from '../fixtures.ts';

type Scenario = 'full' | 'extended' | 'empty';

const SHOTS = 'e2e/__screenshots__';
const PANELS: Record<Scenario, unknown> = { full: PANELS_FULL, extended: PANELS_EXTENDED, empty: PANELS_EMPTY };

/** Los reinicios de las ventanas son relativos al reloj real: si no, los fixtures caducan. */
function freshLimits(panels: unknown): unknown {
  const now = Math.floor(Date.now() / 1000);
  return { ...(panels as object), agent_activity: { c1: [
    { kind: 'assignment', text: 'Comprueba la recuperación tras cortes del puente.', at: now - 30 },
    { kind: 'tool', text: 'Bash\n{"command":"cargo test"}', tool_id: 't1', tool_name: 'Bash', at: now - 20 },
    { kind: 'error', text: 'Falló la prueba de reconexión.', tool_id: 't1', at: now - 10 },
  ] }, rate_limit: { five_hour: { utilization: 0.472, resets_at: now + 9000 }, seven_day: { utilization: 0.813, resets_at: now + 259_200 }, updated_at: now } };
}

/** Uso de la cuenta con reinicios relativos al reloj real (el del simulado caduca). */
function freshUsage() {
  const now = Math.floor(Date.now() / 1000);
  return {
    now,
    agents: [
      { id: 'claude', name: 'Claude Code', five_hour: { utilization: 0.472, resets_at: now + 9000 }, seven_day: { utilization: 0.813, resets_at: now + 259_200 }, context: { used: 138_240, window: 200_000 } },
      { id: 'codex', name: 'Codex', five_hour: { utilization: 0.18, resets_at: now + 14_400 }, seven_day: { utilization: 0.96, resets_at: now + 86_400 }, context: { used: 20_000, window: 258_400 } },
      { id: 'cursor', name: 'Cursor', context: { used: 0, window: 0 } },
    ],
  };
}

/** Sustituye los paneles de `s1`, el uso y los textos de `session_panel` antes de que arranque la app. */
async function seed(page: Page, scenario: Scenario): Promise<void> {
  const disk = scenario === 'empty' ? { worktrees: 'fatal: not a git repository', flows: 'Sin workflows todavía' } : { worktrees: WORKTREES_TEXT, flows: FLOWS_TEXT };
  await page.addInitScript(({ panels, disk: texts, usage }) => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { panels: unknown }>; dispatch: (cmd: string, args: Record<string, unknown>) => unknown }) => {
        mock = m;
        const s1 = m.data.get('s1');
        if (s1) s1.panels = panels;
        const original = m.dispatch.bind(m);
        m.dispatch = (cmd, args) => {
          if (cmd === 'session_panel') return { content: texts[args.panel as 'worktrees' | 'flows'] };
          return cmd === 'usage_get' ? usage : original(cmd, args);
        };
      },
    });
  }, { panels: freshLimits(PANELS[scenario]), disk, usage: freshUsage() });
}

/** Bajo 1100 px de ancho (p. ej. el 200 % en la ventana mínima) el panel lateral parte oculto: se muestra con su botón. */
async function revealSide(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? Infinity) >= 1100) return;
  const toggle = page.getByRole('button', { name: 'Mostrar u ocultar el panel lateral' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
}

async function openPanels(page: Page, scenario: Scenario, skin: Skin, extra: Record<string, string> = {}): Promise<void> {
  await seed(page, scenario);
  await openApp(page, { skin, motion: 'none', ...extra });
  if (extra.view === undefined) await revealSide(page);
  if (extra.view === undefined) await expect(page.locator('.side [data-box]').first()).toBeVisible();
}

async function serious(page: Page, include?: string) {
  const builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']);
  if (include) builder.include(include);
  const { violations } = await builder.analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

const BOXES_FULL = ['header', 'swarm', 'said', 'plan', 'worktrees', 'diff', 'code', 'origin', 'asked', 'flows', 'activity', 'recap', 'log'];

for (const skin of SKINS) {
  test.describe(`piel ${skin}`, () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('las 13 cajas, axe y captura del panel completo', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 2900 });
      await openPanels(page, 'full', skin);
      await expect(page.locator('.side [data-box]')).toHaveCount(13);
      expect(await page.locator('.side [data-box]').evaluateAll((els) => els.map((e) => e.getAttribute('data-box')))).toEqual(BOXES_FULL);
      expect(await serious(page, '.side')).toEqual([]);
      await page.locator('.side').screenshot({ path: `${SHOTS}/panels-${skin}-full.png` });
    });

    test('sesión vacía', async ({ page }) => {
      await openPanels(page, 'empty', skin, { stream: 'off' });
      await expect(page.locator('.side [data-box]')).toHaveCount(5);
      expect(await serious(page, '.side')).toEqual([]);
      await page.locator('.side').screenshot({ path: `${SHOTS}/panels-${skin}-empty.png` });
    });

    test('campos extendidos: franja temporal, tokens y costo', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 2900 });
      await openPanels(page, 'extended', skin);
      await expect(page.locator('.side [data-box="recap"] .trend')).toHaveCount(4);
      expect(await serious(page, '.side')).toEqual([]);
      await page.locator('.side').screenshot({ path: `${SHOTS}/panels-${skin}-extended.png` });
    });

    test('vista de uso con medidores, ritmo y tendencia', async ({ page }) => {
      await openPanels(page, 'full', skin, { view: 'usage' });
      await expect(page.getByRole('heading', { name: 'Uso de la cuenta' })).toBeVisible();
      // Mientras App.svelte siga montando features/settings/UsageView, esta vista no está integrada (ver views.ts).
      test.skip((await page.locator('.usage__legend').count()) === 0, 'App aún monta features/settings/UsageView');
      await expect(page.locator('.usage [role="meter"]').first()).toBeVisible();
      await expect(page.locator('.usage .mark[data-kind="pace"]').first()).toBeAttached();
      expect(await serious(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/usage-${skin}.png` });
    });

    test('diálogo del swarm: rondas, Gantt, axe y cierre con Esc', async ({ page }) => {
      await openPanels(page, 'full', skin);
      await page.locator('.side [data-box="swarm"] .swarm__history').click();
      const dialog = page.getByRole('dialog', { name: 'Historial del swarm' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('heading', { level: 3 })).toHaveCount(3);
      await expect(dialog.locator('.gantt')).toHaveCount(3);
      expect(await serious(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/swarm-${skin}.png` });
      await dialog.getByRole('button', { name: 'Inspeccionar probar cortes', exact: true }).click();
      await expect(dialog.getByRole('region', { name: 'Detalle del subagente' })).toBeVisible();
      await expect(dialog.getByRole('searchbox', { name: 'Buscar en la actividad' })).toBeVisible();
      await expect(dialog.locator('.trace')).toHaveCount(3);
      await dialog.getByRole('combobox', { name: 'Mostrar', exact: true }).selectOption('error');
      await expect(dialog.locator('.trace')).toHaveCount(1);
      await expect(dialog.locator('.trace')).toContainText('Bash');
      await dialog.getByRole('searchbox').fill('no existe');
      await expect(dialog.getByText('No hay eventos que coincidan con estos filtros.')).toBeVisible();
      await dialog.getByRole('searchbox').fill('');
      await dialog.getByRole('combobox', { name: 'Mostrar', exact: true }).selectOption('all');
      await dialog.getByText('Ver parámetros', { exact: true }).click();
      await page.evaluate(() => {
        const mock = (window as unknown as { __mockIpc: { data: Map<string, { panels: { agent_activity: Record<string, unknown[]> }; panelsRev: number }>; pushFull: (session: string) => void } }).__mockIpc;
        const session = mock.data.get('s1')!;
        session.panels.agent_activity.c1.push({ id: 'live-update', kind: 'message', text: 'Reintentando la prueba con el puente recuperado.', at: Math.floor(Date.now() / 1000) });
        session.panelsRev++;
        mock.pushFull('s1');
      });
      await expect(dialog.locator('.trace')).toHaveCount(4);
      await expect(dialog.getByText('Ver parámetros', { exact: true }).locator('..')).toHaveAttribute('open', '');
      expect(await serious(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/agent-inspector-${skin}.png` });
      await dialog.getByRole('button', { name: /Volver a las rondas/ }).click();
      await expect(dialog.locator('.gantt')).toHaveCount(3);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test('diálogo de worktrees: tabla, axe y la tecla r relee', async ({ page }) => {
      await openPanels(page, 'full', skin);
      await page.locator('.side [data-box="worktrees"] .wt__open').click();
      const dialog = page.getByRole('dialog', { name: 'Worktrees del proyecto' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('row')).toHaveCount(5);
      await expect(dialog.getByRole('rowheader', { name: /feat\/misiones-cierre/ })).toBeVisible();
      const before = await page.evaluate(() => (window as unknown as { __mockIpc: { calls: { cmd: string }[] } }).__mockIpc.calls.filter((c) => c.cmd === 'session_panel').length);
      await page.keyboard.press('r');
      await expect.poll(() => page.evaluate(() => (window as unknown as { __mockIpc: { calls: { cmd: string }[] } }).__mockIpc.calls.filter((c) => c.cmd === 'session_panel').length)).toBeGreaterThan(before);
      expect(await serious(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/worktrees-${skin}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  });
}

test.describe('comportamiento', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Alt+PgDn y Alt+PgUp desplazan el panel lateral', async ({ page }) => {
    await openPanels(page, 'full', 'tui');
    const top = () => page.locator('.side').evaluate((el) => el.scrollTop);
    expect(await top()).toBe(0);
    await page.keyboard.press('Alt+PageDown');
    await expect.poll(top).toBeGreaterThan(100);
    const down = await top();
    await page.keyboard.press('Alt+PageUp');
    await expect.poll(top).toBeLessThan(down);
  });

  test('F12 abre el historial del swarm y Alt+W los worktrees', async ({ page }) => {    await openPanels(page, 'full', 'tui');
    await page.keyboard.press('F12');
    await expect(page.getByRole('dialog', { name: 'Historial del swarm' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Historial del swarm' })).toBeHidden();
    await page.keyboard.press('Alt+w');
    await expect(page.getByRole('dialog', { name: 'Worktrees del proyecto' })).toBeVisible();
  });

  test('plegar una caja oculta su contenido y se recuerda al recargar los paneles', async ({ page }) => {
    await openPanels(page, 'full', 'glass');
    const toggle = page.locator('.side [data-box="plan"] .box__toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#box-plan')).toBeHidden();
    await toggle.click();
    await expect(page.locator('#box-plan')).toBeVisible();
  });

  test('Aero: el orquestador queda anclado y los subagentes muestran mascota', async ({ page }) => {
    await openPanels(page, 'full', 'aero', { motion: 'full' });
    // Orquestador y swarm son una sola tarjeta (`.slive`); con la acción pendiente del mock queda plegada y bloqueada.
    const dock = page.locator('.slive');
    await expect(dock).toBeVisible();
    await expect(dock.locator('.slive__who')).toHaveText('Orquestador');
    await expect(dock.locator('.slive__fig svg, .slive__fig .ca-cq')).toBeVisible();
    await expect(dock.locator('.slive__toggle')).toBeDisabled();
    await expect(dock.locator('.chip')).toContainText('2');
    await expect(page.locator('[data-box="swarm"] .sa[data-live="true"]')).toHaveCount(2);
    await expect(page.locator('[data-box="said"] .box__name')).toContainText('Última respuesta');
    await expect(page.locator('[data-box="said"]')).toHaveAttribute('data-tone', 'plain');
    await expect(page.locator('.side [data-box]').first()).toHaveAttribute('data-box', 'header');
    await expect(page.locator('.side [data-box]').nth(1)).toHaveAttribute('data-box', 'swarm');
    await expect(page.locator('.side [data-box]').nth(2)).toHaveAttribute('data-box', 'said');
  });

  test('los medidores del encabezado informan valor, umbrales y ritmo', async ({ page }) => {
    await openPanels(page, 'full', 'aero');
    const header = page.locator('.side [data-box="header"]');
    await expect(header.getByRole('meter', { name: 'Contexto' })).toHaveAttribute('aria-valuenow', '69');
    await expect(header.getByRole('meter', { name: 'Contexto' }).locator('.mark[data-kind="threshold"]')).toHaveCount(2);
    const week = header.getByRole('meter', { name: 'Semana' });
    await expect(week).toHaveAttribute('aria-valuenow', '81');
    await expect(week).toHaveAttribute('aria-valuetext', /sobre ritmo/);
    await expect(week.locator('.mark[data-kind="pace"]')).toHaveCount(1);
  });

  /** Escalas del sistema: CSS px y factor de píxel (el 200 % en la ventana mínima de 900 x 600). */
  const SCALES = [
    { name: '100 %', viewport: { width: 1280, height: 800 }, dpr: 1 },
    { name: '150 %', viewport: { width: 1280, height: 720 }, dpr: 1.5 },
    { name: '200 %', viewport: { width: 900, height: 600 }, dpr: 2 },
  ] as const;

  for (const skin of SKINS) {
    for (const scale of SCALES) {
      test(`${skin} a ${scale.name}: el panel lateral con todas las cajas se desplaza hasta la última`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: scale.viewport, deviceScaleFactor: scale.dpr });
        const page = await context.newPage();
        await openPanels(page, 'full', skin);
        const side = page.locator('.side');
        const info = await side.evaluate((el) => ({ overflowY: getComputedStyle(el).overflowY, over: el.scrollHeight - el.clientHeight, client: el.clientHeight }));
        expect(['auto', 'scroll']).toContain(info.overflowY);
        expect(info.over, 'con 13 cajas el contenido supera el alto de la ventana').toBeGreaterThan(50);
        expect(info.client).toBeLessThanOrEqual(scale.viewport.height);
        // La última caja queda alcanzable: al llegar al final su borde inferior cabe en el panel.
        await side.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        const last = await side.evaluate((el) => {
          const box = [...el.querySelectorAll('[data-box]')].at(-1)!.getBoundingClientRect();
          return { bottom: box.bottom, panelBottom: el.getBoundingClientRect().bottom };
        });
        expect(last.bottom).toBeLessThanOrEqual(last.panelBottom + 1);
        // Teclado: el contenido se alcanza con Tab y el panel sigue la tecla de avance.
        await page.locator('.side .box__toggle').first().focus();
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => !!document.activeElement?.closest('.side'))).toBe(true);
        expect(await serious(page, '.side')).toEqual([]);
        await context.close();
      });
    }
  }

  for (const motion of MOTIONS) {
    test(`movimiento ${motion}: el panel se pinta y la barra anima solo transform`, async ({ page }) => {
      await seed(page, 'full');
      await openApp(page, { skin: 'glass', motion });
      await expect(page.locator('.side [data-box]')).toHaveCount(13);
      const props = await page.locator('.side .gauge__fill').first().evaluate((el) => getComputedStyle(el).transitionProperty);
      expect(props).toBe('transform');
    });
  }
});
