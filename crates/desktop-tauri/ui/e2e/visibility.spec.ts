/**
 * Visibilidad de lo que hace el agente y robustez de las acciones: píldora de actividad, tarjetas de herramienta,
 * árbol y pestañas con estado, errores que no se pierden, desconexión, «ir al final», teclas de la tarjeta de permiso,
 * barra del agente en una fila, escritura en vivo de diffs y mascota de Aero.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp, openClosedSession } from './helpers.ts';

async function serious(page: Page, include?: string): Promise<string[]> {
  const builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']);
  if (include) builder.include(include);
  const { violations } = await builder.analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

/** Hace que `session_command` falle con ese texto (como un servicio que rechaza la orden). */
async function rejectCommands(page: Page, message: string): Promise<void> {
  await page.evaluate((text) => {
    const ipc = (window as unknown as { __mockIpc: { call: (cmd: string, ...a: unknown[]) => Promise<unknown> } }).__mockIpc;
    const original = ipc.call.bind(ipc);
    ipc.call = (cmd, ...args) => (cmd === 'session_command' ? Promise.reject(new Error(text)) : original(cmd, ...args));
  }, message);
}

const composer = (page: Page) => page.getByLabel('Mensaje para el agente');

test.describe('actividad en vivo', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none' });
  });

  test('con un permiso pendiente la píldora dice a qué espera; al resolverlo muestra la herramienta en curso', async ({ page }) => {
    const pill = page.locator('.act');
    await expect(pill).toContainText('Esperando tu permiso');
    await expect(pill).toContainText('Bash');
    await page.locator('.chat__dock').getByRole('button', { name: /^Permitir/ }).first().click();
    // Tras el permiso queda la pregunta del mock: mientras siga pendiente la píldora sigue esperando a la persona.
    await expect(pill).toContainText('Esperando tu respuesta');
    await page.locator('.chat__dock').getByRole('button', { name: /^Descartar/ }).click();
    await expect(page.locator('.chat__dock')).toHaveCount(0);
    await expect(pill).toContainText('Ejecutando');
    await expect(pill).toContainText('cargo test -p desktop-tauri supervisor');
    await expect(pill.locator('.act__time')).toHaveText(/\d+ s/);
  });

  test('la tarjeta de la herramienta en curso se despliega y muestra su estado', async ({ page }) => {
    const running = page.locator('.tool[data-status="Running"]').first();
    await expect(running).toBeVisible();
    await expect(running).toContainText('en curso');
    const line = running.locator('.tool__line');
    await expect(line).toHaveAttribute('aria-expanded', 'false');
    await line.click();
    await expect(line).toHaveAttribute('aria-expanded', 'true');
    await expect(running.locator('.tool__more')).toContainText('cargo test -p desktop-tauri supervisor');
  });

  test('una pestaña de fondo que deja de trabajar muestra Listo hasta abrirla', async ({ page }) => {
    await page.evaluate(() => {
      const mock = (window as unknown as { __mockIpc: { call: (cmd: string, args: unknown) => Promise<unknown> } }).__mockIpc;
      return mock.call('session_command', { request_id: 'e2e-unseen-send', command: { type: 'send', data: { session: 's3', text: 'ping', attachments: [] } } });
    });
    const tab = page.locator('.tab', { hasText: 'revisión del servicio' });
    await expect(tab.locator('.status[data-s="busy"]')).toBeVisible();
    await page.evaluate(() => {
      const mock = (window as unknown as { __mockIpc: { call: (cmd: string, args: unknown) => Promise<unknown> } }).__mockIpc;
      return mock.call('session_command', { request_id: 'e2e-unseen', command: { type: 'interrupt', data: { session: 's3' } } });
    });
    await expect(tab).toHaveAttribute('data-unseen', 'true');
    await expect(tab.getByLabel('Listo para ver')).toBeVisible();
    await expect(page.locator('.sess-item[data-unseen="true"] .sess', { hasText: 'revisión del servicio' })).toBeVisible();
    await tab.locator('.tab__main').click();
    await expect(tab).toHaveAttribute('data-unseen', 'false');
    await expect(tab.getByLabel('Listo para ver')).toHaveCount(0);
  });

  test('las sesiones con algo pendiente se ven en pestañas, árbol y título de la ventana', async ({ page }) => {
    await expect(page).toHaveTitle(/^\(\d+\) esperando( · \d+ trabajando)? · DeskPilot$/);
    const waitingTab = page.locator('.tab', { hasText: 'puente stdio' });
    await expect(waitingTab.locator('.badge')).toHaveText('1');
    const treeRow = page.locator('.sess', { hasText: 'puente stdio' });
    await expect(treeRow.locator('.badge')).toHaveText('1');
    await expect(treeRow.locator('.sess__act')).toContainText('Esperando');
    await expect(treeRow).toHaveAttribute('title', /puente stdio/);
  });

  test('en Misiones la pestaña de la sesión deja de marcarse como la actual', async ({ page }) => {
    await expect(page.locator('.tab[data-active="true"]')).toHaveCount(1);
    await page.keyboard.press('Alt+m');
    await expect(page.locator('.center')).toHaveAttribute('data-view', 'missions');
    await expect(page.locator('.tab[data-active="true"]')).toHaveCount(0);
    await expect(page.locator('.tab__main[aria-current="true"]')).toHaveCount(0);
  });

  test('al despegarse del fondo aparece «Actividad nueva» y lleva de vuelta', async ({ page }) => {
    const list = page.locator('.vlist');
    await list.evaluate((el) => { el.dispatchEvent(new WheelEvent('wheel', { deltaY: -300 })); el.scrollTop = 0; });
    const tail = page.getByRole('button', { name: /Actividad nueva/ });
    await expect(tail).toBeVisible();
    await expect(tail).toContainText('Esperando tu permiso');
    await tail.click();
    await expect(tail).toBeHidden();
    expect(await list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(60);
  });

  test('un lector de pantalla recibe un aviso de estado sin ruido', async ({ page }) => {
    await expect(page.locator('.chat p.sr-only[role="status"]').first()).toContainText(/Esperando tu permiso|trabajando/);
  });

  test('el panel Última respuesta conserva el Assistant persistido mientras hay stream', async ({ page }) => {
    await openApp(page, { stream: 'frozen', motion: 'none' });
    await page.locator('.side').getByRole('tab', { name: 'Historial' }).click();
    const said = page.locator('[data-box="said"]');
    await expect(said.locator('.box__name')).toContainText('Última respuesta');
    await expect(said).toContainText('esqueleto del transporte');
    await expect(said).not.toContainText('Voy a cubrir tres casos');
  });
});

test.describe('tarjeta de permiso', () => {
  test('a 900 x 700 los botones quedan a la vista y se ve qué reglas recordaría «siempre»', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 700 });
    await openApp(page, { stream: 'off', motion: 'none' });
    const allow = page.locator('.chat__dock').getByRole('button', { name: /^Permitir/ }).first();
    await expect(allow).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.card__rules')).toContainText('Bash(cargo test:*)');
  });

  test('las teclas Y/N solo actúan con el foco dentro de la tarjeta', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none' });
    await page.locator('.vlist').focus();
    await page.keyboard.press('y');
    await expect(page.locator('.chat__dock')).toHaveCount(1);
    await page.locator('.chat__dock').focus();
    await page.keyboard.press('y');
    // El permiso se resuelve y le sigue la pregunta del mock: el dock sigue, ya sin la tarjeta de permiso.
    await expect(page.locator('.chat__dock .card')).toHaveCount(0);
    await expect(page.locator('.chat__dock .qform')).toHaveCount(1);
  });

  test('un rechazo del servicio deja la tarjeta y avisa con un error que no desaparece solo', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none' });
    await rejectCommands(page, 'el servicio rechazó la orden');
    await page.locator('.chat__dock').getByRole('button', { name: /^Permitir/ }).first().click();
    const alert = page.locator('.notice[role="alert"]');
    await expect(alert).toContainText('el servicio rechazó la orden');
    await expect(page.locator('.chat__dock')).toHaveCount(1);
    await page.waitForTimeout(5000);
    await expect(alert).toBeVisible();
    await alert.getByRole('button', { name: 'Descartar el aviso' }).click();
    await expect(alert).toBeHidden();
  });
});

test.describe('envío y conexión', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none' });
  });

  test('si el envío falla el error queda junto al campo y el texto se conserva', async ({ page }) => {
    await rejectCommands(page, 'cuota agotada');
    await composer(page).fill('hola');
    await composer(page).press('Enter');
    await expect(page.locator('.composer__note[role="alert"]')).toContainText('cuota agotada');
    await expect(composer(page)).toHaveValue('hola');
  });

  test('sin conexión el envío se desactiva con su motivo y «Reintentar» vuelve a conectar', async ({ page }) => {
    await page.evaluate(() => (window as unknown as { __mockIpc: { simulateOutage(ms: number): void } }).__mockIpc.simulateOutage(60_000));
    await composer(page).fill('hola');
    await expect(page.getByRole('button', { name: 'Enviar' }).or(page.getByRole('button', { name: 'Encolar' }))).toBeDisabled();
    await expect(page.locator('#composer-offline')).toContainText('Sin conexión');
    const retry = page.getByRole('button', { name: 'Reintentar', exact: true });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.locator('#composer-offline')).toBeHidden();
  });

  test('Interrumpir muestra «Interrumpiendo…» y queda deshabilitado', async ({ page }) => {
    // El servicio simulado interrumpe al instante: se retrasa la orden para ver el estado intermedio.
    await page.evaluate(() => {
      const ipc = (window as unknown as { __mockIpc: { call: (cmd: string, ...a: unknown[]) => Promise<unknown> } }).__mockIpc;
      const original = ipc.call.bind(ipc);
      ipc.call = (cmd, ...args) => (cmd === 'session_command' ? new Promise((done) => setTimeout(() => done(original(cmd, ...args)), 2000)) : original(cmd, ...args));
    });
    const stop = page.getByRole('button', { name: 'Interrumpir al agente' });
    await expect(stop).toBeVisible();
    await stop.click();
    const waiting = page.getByRole('button', { name: 'Interrumpiendo…' });
    await expect(waiting).toBeDisabled();
  });
});

test.describe('barra del agente', () => {
  test('cabe en una fila y agrupa las acciones menos usadas en el menú ⋯', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none' });
    const heights = await page.locator('.abar').evaluate((el) => el.getBoundingClientRect().height);
    expect(heights).toBeLessThan(96);
    await expect(page.getByRole('button', { name: 'Interrumpir' })).toHaveCount(1);
    const more = page.getByRole('button', { name: 'Más acciones' });
    await more.click();
    const menu = page.getByRole('menu', { name: 'Más acciones' });
    await expect(menu.getByRole('menuitem', { name: /Exportar/ })).toBeVisible();
    await expect(menu.getByRole('menuitemcheckbox', { name: /Buscar en la conversación/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
  });

  test('modelo, permisos y contexto viven en un único nodo y la caja del agente no los repite', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { stream: 'off', motion: 'none' });
    const bar = page.locator('.abar');
    await expect(bar.getByRole('button', { name: /^Modelo:/ })).toHaveCount(1);
    await expect(bar.getByRole('button', { name: /^Modo de permisos:/ })).toHaveCount(1);
    await expect(bar.locator('.ctxmeter')).toHaveCount(1);
    await expect(page.locator('.ctxmeter')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Modelo:/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Modo de permisos:/ })).toHaveCount(1);
    await expect(page.locator('[data-box="header"]')).toHaveCount(0);
    await expect(page.locator('.side').getByRole('meter')).toHaveCount(0);
  });

  test('el menú del medidor lista contexto, semana y ventana de 5 h; Escape lo cierra', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedWeek(page, 0.82);
    await openApp(page, { stream: 'off', motion: 'none' });
    const meter = page.locator('.ctxmeter__btn');
    await meter.click();
    const pop = page.locator('.ctxmeter__pop');
    await expect(pop.getByRole('meter', { name: 'Contexto' })).toBeVisible();
    await expect(pop.getByRole('meter', { name: 'Semana' })).toHaveAttribute('aria-valuenow', '82');
    await expect(pop.getByRole('meter', { name: 'Ventana de 5 horas' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(meter).toBeFocused();
  });
});

test.describe('barra de estado', () => {
  test('avisa «Semana N %» cuando la semana pasa del 80 %', async ({ page }) => {
    await seedWeek(page, 0.82);
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.locator('.sbar__week')).toHaveText(/Semana\s*82 %/);
  });

  test('con la semana al 50 % no avisa; sin cwd, agente, contexto, piel ni movimiento', async ({ page }) => {
    await seedWeek(page, 0.5);
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.locator('.sbar__week')).toHaveCount(0);
    await expect(page.locator('.sbar__cwd, .sbar__agent, .sbar__theme, .sbar__motion, .sbar__look')).toHaveCount(0);
    await expect(page.locator('.sbar')).not.toContainText('Contexto');
  });

  test('el estado de la conexión es un enlace que reintenta cuando se pierde el enlace', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.locator('.sbar__retry')).toHaveCount(0);
    await page.evaluate(() => (window as unknown as { __mockIpc: { simulateOutage(ms: number): void } }).__mockIpc.simulateOutage(60_000));
    const link = page.locator('.sbar__retry');
    await expect(link).toHaveText('Reconectando');
    await link.click();
    await expect(page.locator('.sbar__retry')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator('.sbar__link')).toContainText('Conectado');
  });
});

/** Paneles y uso del servicio simulado con la semana a `week` (0..1) y reinicios relativos al reloj real (los del simulado caducan). */
async function seedWeek(page: Page, week: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const limit = { five_hour: { utilization: 0.3, resets_at: now + 9000 }, seven_day: { utilization: week, resets_at: now + 259_200 }, updated_at: now };
  await page.addInitScript(({ rate, usage }) => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { panels: Record<string, unknown> }>; dispatch: (cmd: string, args: Record<string, unknown>) => unknown }) => {
        mock = m;
        for (const d of m.data.values()) d.panels = { ...d.panels, rate_limit: rate, context_tokens: 100_000, context_window: 200_000 };
        const original = m.dispatch.bind(m);
        m.dispatch = (cmd, args) => (cmd === 'usage_get' ? usage : original(cmd, args));
      },
    });
  }, { rate: limit, usage: { now, agents: [{ id: 'claude', name: 'Claude Code', five_hour: limit.five_hour, seven_day: limit.seven_day }] } });
}

test.describe('ventana estrecha', () => {
  test('a 900 px el panel lateral parte oculto y se abre con su botón', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.locator('.side')).toHaveCount(0);
    expect(await page.locator('.center').evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(600);
    await page.getByRole('button', { name: 'Mostrar u ocultar el panel lateral' }).click();
    await expect(page.locator('.side')).toBeVisible();
  });
});

test.describe('escritura en vivo de código y diffs', () => {
  /** Estilos calculados de una línea `.reveal.reveal-tint` de prueba (el contrato que usan el bloque de código y los diffs). */
  async function probe(page: Page) {
    return page.evaluate(() => {
      const el = document.createElement('div');
      el.className = 'reveal reveal-tint';
      el.style.setProperty('--k', '3');
      el.style.setProperty('--step', '20ms');
      document.body.append(el);
      const s = getComputedStyle(el);
      const tint = getComputedStyle(el, '::before');
      const out = { name: s.animationName, duration: s.animationDuration, delay: s.animationDelay, tint: tint.animationName };
      el.remove();
      return out;
    });
  }

  test('movimiento completo: cada línea entra con opacity + translateY, escalonada, y el velo del diff se desvanece', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'full' });
    expect(await probe(page)).toEqual({ name: 'line-in', duration: '0.16s', delay: '0.06s', tint: 'tint-out' });
  });

  test('movimiento sutil: solo un fundido, más corto', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'subtle' });
    const out = await probe(page);
    expect(out.name).toBe('line-fade');
    expect(parseFloat(out.duration)).toBeLessThan(0.16);
  });

  test('sin movimiento no hay animación de aparición', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none' });
    const out = await probe(page);
    expect(out.duration).toBe('0s');
    expect(out.delay).toBe('0s');
  });
});

test.describe('mascota de la piel Aero', () => {
  test('la gota refleja el estado de la sesión y se queda quieta sin movimiento', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, { skin: 'aero', stream: 'off', motion: 'full' });
    const drop = page.locator('.tree__foot svg.am');
    await expect(drop).toBeVisible();
    await expect(drop).toHaveAttribute('data-state', 'waiting');
    await expect(drop).toHaveAttribute('data-run', 'true');
    await expect(drop.locator('.am__q')).toBeVisible();
    await openClosedSession(page);
    await expect(drop).toHaveAttribute('data-state', 'ok');
    await page.locator('.sess', { hasText: 'formulario de contacto' }).click();
    await expect(drop).toHaveAttribute('data-state', 'killed');
  });

  test('con movimiento sutil o nulo no se anima', async ({ page }) => {
    for (const motion of ['subtle', 'none']) {
      await openApp(page, { skin: 'aero', stream: 'off', motion });
      await expect(page.locator('.tree__foot svg.am')).toHaveAttribute('data-run', 'false');
    }
  });

  test('cada piel trae su mascota: terminal (CRT), robot (TUI), orbe (Glass) y gota (Aero)', async ({ page }) => {
    const kinds = { crt: '.mascot[data-kind="terminal"]', tui: '.mascot[data-kind="robot"]', glass: '.gm', aero: 'svg.am' } as const;
    for (const [skin, selector] of Object.entries(kinds)) {
      await openApp(page, { skin, stream: 'off', motion: 'none' });
      await expect(page.locator(`.tree__foot ${selector}`), skin).toHaveCount(1);
      for (const other of Object.values(kinds).filter((s) => s !== selector)) await expect(page.locator(`.tree__foot ${other}`), `${skin} sin ${other}`).toHaveCount(0);
    }
  });
});

test.describe('accesibilidad de lo nuevo', () => {
  for (const skin of SKINS) {
    test(`${skin}: axe limpio con permiso pendiente, píldora y árbol con estado`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openApp(page, { skin, stream: 'off', motion: 'none' });
      expect(await serious(page)).toEqual([]);
    });
  }
});
