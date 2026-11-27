/**
 * Paneles contra el servidor simulado con fixtures de `panel_data`: las cajas por sección y el historial con sus cinco
 * filtros, el uso, los diálogos de swarm y worktrees y el desplazamiento con Alt+PgUp/PgDn, en las 4 pieles, con axe y capturas.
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
async function seed(page: Page, scenario: Scenario, mode = ''): Promise<void> {
  const disk = scenario === 'empty' ? { worktrees: 'fatal: not a git repository', flows: 'Sin workflows todavía' } : { worktrees: WORKTREES_TEXT, flows: FLOWS_TEXT };
  await page.addInitScript(({ panels, disk: texts, usage, mode: permissionMode }) => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { panels: unknown; permissionMode: string }>; dispatch: (cmd: string, args: Record<string, unknown>) => unknown }) => {
        mock = m;
        const s1 = m.data.get('s1');
        if (s1) s1.panels = panels;
        if (permissionMode) for (const d of m.data.values()) d.permissionMode = permissionMode;
        const original = m.dispatch.bind(m);
        m.dispatch = (cmd, args) => {
          if (cmd === 'session_panel') return { content: texts[args.panel as 'worktrees' | 'flows'] };
          return cmd === 'usage_get' ? usage : original(cmd, args);
        };
      },
    });
  }, { panels: freshLimits(PANELS[scenario]), disk, usage: freshUsage(), mode });
}

/** Bajo 1100 px de ancho (p. ej. el 200 % en la ventana mínima) el panel lateral parte oculto: se muestra con su botón. */
async function revealSide(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? Infinity) >= 1100) return;
  const toggle = page.getByRole('button', { name: 'Mostrar u ocultar el panel lateral' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
}

/** En ventana estrecha (< 1100 px) el árbol es un cajón: lo abre si no está a la vista (y cierra el lateral). */
async function revealTree(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? Infinity) >= 1100) return;
  const toggle = page.getByRole('button', { name: 'Panel de sesiones' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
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

/** Orden en el DOM: las secciones «Ahora», «Cambios» e «Historial» (esta con su filtro «Dicho» abierto); no hay caja del agente. */
const BOXES_FULL = ['swarm', 'plan', 'activity', 'flows', 'diff', 'worktrees', 'code', 'said'];

/** Filtros del historial y la caja que cada uno monta. */
const HISTORY = [['Origen', 'origin'], ['Preguntado', 'asked'], ['Dicho', 'said'], ['Resumen', 'recap'], ['Log', 'log']] as const;

/** Abre una sección del panel lateral por su nombre. */
async function openTab(page: Page, name: 'Ahora' | 'Cambios' | 'Historial'): Promise<void> {
  const tab = page.locator('.side').getByRole('tab', { name, exact: false });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Abre el historial y elige uno de sus filtros por su rótulo. */
async function openHistory(page: Page, label: (typeof HISTORY)[number][0]): Promise<void> {
  await openTab(page, 'Historial');
  const chip = page.locator('.side .hist__chip', { hasText: label });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Lo que desborda en el panel lateral: elementos de las pestañas y de los filtros que se salen de su caja o recortan
 * su contenido sin «…», y el panel o la pestaña visible con más alto que el disponible.
 */
async function sideOverflow(page: Page) {
  return page.locator('.side').evaluate((side) => {
    const edge = side.getBoundingClientRect();
    const out: string[] = [];
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
    for (const el of side.querySelectorAll<HTMLElement>('.side__tab, .hist__chip, .box__toggle')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > edge.right + 1 || r.left < edge.left - 1) out.push(`${name(el)} sale del panel (${Math.round(r.left)}–${Math.round(r.right)})`);
    }
    for (const el of side.querySelectorAll<HTMLElement>('.side__tabs, .side__tab, .hist__chip, .box__toggle')) {
      const clipsWithEllipsis = getComputedStyle(el).textOverflow === 'ellipsis';
      if (!clipsWithEllipsis && el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} recorta ${el.scrollWidth - el.clientWidth}px`);
    }
    if (side.scrollHeight > side.clientHeight + 1) out.push(`el panel desborda ${side.scrollHeight - side.clientHeight}px de alto`);
    return out;
  });
}

/** Si la pestaña visible necesita desplazarse como un todo (las cajas ya no pueden encogerse más). */
async function paneScrolls(page: Page): Promise<number> {
  return page.locator('.side__pane:not([hidden])').evaluate((el) => el.scrollHeight - el.clientHeight);
}

for (const skin of SKINS) {
  test.describe(`piel ${skin}`, () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('las cajas por sección, el historial con sus cinco filtros, axe y captura del panel completo', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 2900 });
      await openPanels(page, 'full', skin);
      await expect(page.locator('.side [data-box]')).toHaveCount(BOXES_FULL.length);
      expect(await page.locator('.side [data-box]').evaluateAll((els) => els.map((e) => e.getAttribute('data-box')))).toEqual(BOXES_FULL);
      await expect(page.locator('.side [data-box="header"]')).toHaveCount(0);
      for (const [label, box] of HISTORY) {
        await openHistory(page, label);
        await expect(page.locator('.side .hist [data-box]')).toHaveAttribute('data-box', box);
      }
      await openHistory(page, 'Dicho');
      await openTab(page, 'Ahora');
      expect(await serious(page, '.side')).toEqual([]);
      await page.locator('.side').screenshot({ path: `${SHOTS}/panels-${skin}-full.png` });
    });

    test('sesión vacía', async ({ page }) => {
      await openPanels(page, 'empty', skin, { stream: 'off' });
      // Sin paneles sigue la última respuesta del historial del simulado (como en `boxes.test.ts`).
      await expect(page.locator('.side [data-box]')).toHaveCount(3);
      expect(await serious(page, '.side')).toEqual([]);
      await page.locator('.side').screenshot({ path: `${SHOTS}/panels-${skin}-empty.png` });
    });

    test('campos extendidos: franja temporal, tokens y costo', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 2900 });
      await openPanels(page, 'extended', skin);
      await openHistory(page, 'Resumen');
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
      await openTab(page, 'Cambios');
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

  test('Alt+PgDn y Alt+PgUp cambian de pestaña; las flechas recorren las pestañas con el foco', async ({ page }) => {
    await openPanels(page, 'full', 'tui');
    const selected = () => page.locator('.side [role="tab"][aria-selected="true"]').getAttribute('id');
    expect(await selected()).toBe('side-tab-now');
    await page.keyboard.press('Alt+PageDown');
    await expect.poll(selected).toBe('side-tab-changes');
    await expect(page.locator('#side-pane-changes')).toBeVisible();
    await expect(page.locator('#side-pane-now')).toBeHidden();
    await page.keyboard.press('Alt+PageUp');
    await page.keyboard.press('Alt+PageUp');
    await expect.poll(selected).toBe('side-tab-history');
    await page.locator('#side-tab-history').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(selected).toBe('side-tab-now');
    await expect(page.locator('#side-tab-now')).toBeFocused();
    await page.keyboard.press('End');
    await expect.poll(selected).toBe('side-tab-history');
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
    await expect(dock.locator('.slive__count')).toContainText('2');
    await expect(page.locator('[data-box="swarm"] .sa[data-live="true"]')).toHaveCount(2);
    await expect(page.locator('.side [data-box]').first()).toHaveAttribute('data-box', 'swarm');
    await expect(page.locator('#side-pane-now [data-box]').first()).toHaveAttribute('data-box', 'swarm');
    await expect(page.locator('#side-tab-now .side__live')).toBeVisible();
    await openHistory(page, 'Dicho');
    await expect(page.locator('[data-box="said"] .box__name')).toContainText('Última respuesta');
    await expect(page.locator('[data-box="said"]')).toHaveAttribute('data-tone', 'plain');
  });

  test('los medidores del menú de contexto informan valor, umbrales y ritmo', async ({ page }) => {
    await openPanels(page, 'full', 'aero');
    await expect(page.locator('.side').getByRole('meter')).toHaveCount(0);
    await page.locator('.ctxmeter__btn').click();
    const pop = page.locator('.ctxmeter__pop');
    await expect(pop.getByRole('meter', { name: 'Contexto' })).toHaveAttribute('aria-valuenow', '69');
    await expect(pop.getByRole('meter', { name: 'Contexto' }).locator('.mark[data-kind="threshold"]')).toHaveCount(2);
    const week = pop.getByRole('meter', { name: 'Semana' });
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
      test(`${skin} a ${scale.name}: sin desbordes en ninguna sesión ni pestaña, con el modo de permisos más largo`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: scale.viewport, deviceScaleFactor: scale.dpr });
        const page = await context.newPage();
        await seed(page, 'full', 'bypassPermissions');
        await openApp(page, { skin, motion: 'none' });
        await revealTree(page);
        const rows = page.locator('.tree .sess');
        const count = await rows.count();
        expect(count, 'el simulado trae sesiones en varios estados').toBeGreaterThan(3);
        const problems: string[] = [];
        for (let i = 0; i < count; i++) {
          await revealTree(page);
          const row = rows.nth(i);
          const label = (await row.locator('.sess__label').textContent())?.trim() ?? `#${i}`;
          await row.click();
          await revealSide(page);
          await expect(page.locator('.side .side__tabs')).toBeVisible();
          for (const tab of ['Ahora', 'Cambios', 'Historial'] as const) {
            await openTab(page, tab);
            for (const p of await sideOverflow(page)) problems.push(`${label} · ${tab}: ${p}`);
            // En la ventana mínima al 200 % se tolera que la pestaña se desplace; en el resto, las cajas reparten el alto.
            const over = await paneScrolls(page);
            if (scale.dpr < 2 && over > 1) problems.push(`${label} · ${tab}: la pestaña se desplaza ${over}px`);
          }
        }
        expect(problems).toEqual([]);
        expect(await serious(page, '.side')).toEqual([]);
        await context.close();
      });
    }
  }

  for (const motion of MOTIONS) {
    test(`movimiento ${motion}: el panel se pinta y la barra anima solo transform`, async ({ page }) => {
      await seed(page, 'full');
      await openApp(page, { skin: 'glass', motion });
      await expect(page.locator('.side [data-box]')).toHaveCount(8);
      await page.locator('.ctxmeter__btn').click();
      const props = await page.locator('.ctxmeter__pop .gauge__fill').first().evaluate((el) => getComputedStyle(el).transitionProperty);
      expect(props).toBe('transform');
    });
  }
});
