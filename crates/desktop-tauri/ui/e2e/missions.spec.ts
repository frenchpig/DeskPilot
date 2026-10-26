/**
 * Misiones y equipos contra el servicio simulado (`features/missions/mock-sim.ts`): flujo completo,
 * teclado, formularios y axe en las cuatro pieles. El simulador avanza solo cuando el test se lo pide.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp } from './helpers.ts';

const DIR = 'e2e/__screenshots__';

async function openMissions(page: Page, params: Record<string, string> = {}): Promise<void> {
  await openApp(page, { stream: 'off', motion: 'none', ...params });
  await page.keyboard.press('Alt+m');
  await expect(page.getByRole('heading', { name: 'Misiones', level: 2 }).first()).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
}

/** Avanza una misión del simulador y espera a que la vista lo refleje. */
async function advance(page: Page, objective: string, times = 1): Promise<void> {
  await page.evaluate(
    ({ objective, times }) => {
      const sim = window.__missionsSim!;
      const mission = [...sim.missions.values()].find((m) => m.objective.includes(objective))!;
      for (let i = 0; i < times; i++) sim.advanceAndPublish(mission.id);
    },
    { objective, times },
  );
}

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

declare global {
  interface Window {
    __missionsSim?: import('../src/features/missions/mock-sim.ts').MissionsSim;
  }
}

test.describe('resumen', () => {
  test('lo que necesita a la persona va primero y cada fila explica su estado', async ({ page }) => {
    await openMissions(page);
    const rows = page.getByRole('row');
    await expect(rows).toHaveCount(6);
    await expect(rows.nth(1)).toContainText('pide permiso');
    await expect(rows.nth(1)).toContainText('contrato de pagos');
    await expect(rows.nth(2)).toContainText('tarea detenida');
    await expect(rows.nth(3)).toContainText('espera aprobación');
    await expect(page.getByText('5 en total · 4 en marcha')).toBeVisible();
  });

  test('FLIP: al reordenarse el resumen las filas se desplazan con transform y no con layout', async ({ page }) => {
    await openMissions(page, { motion: 'full' });
    const row = page.getByRole('row').filter({ hasText: 'Documentar la API pública' });
    await expect(row).toBeVisible();
    await page.evaluate(() => {
      const sim = window.__missionsSim!;
      sim.handle('mission_start', { team_id: 'team-infra', coordinator: { backend: 'claude', model: 'x' }, objective: 'Una misión que entra', request_id: 'flip' });
    });
    await expect(page.getByRole('row').filter({ hasText: 'Una misión que entra' })).toBeVisible();
    const props = await row.evaluate((el) => el.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)))));
    expect(props.length).toBeGreaterThan(0);
    expect([...new Set(props)]).toEqual(['transform']);
  });

  test('abrir una misión muestra etapas, carriles, tarjeta de permiso y eventos', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /contrato de pagos/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: /contrato de pagos/ })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Etapas de la misión' }).getByRole('listitem').filter({ hasText: 'ejecución' })).toHaveAttribute('aria-current', 'step');
    await expect(page.getByRole('region', { name: 'Carriles' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Permisos y preguntas pendientes' })).toContainText('Bash');
    await expect(page.getByRole('list', { name: 'Eventos de la misión' })).toContainText('pide permiso: Bash');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('table')).toBeVisible();
  });
});

test.describe('flujo de una misión', () => {
  test('crear, aprobar, permitir, resolver una detención y cerrar', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Nueva misión/ }).click();
    await expect(page.getByRole('heading', { name: 'Nueva misión', level: 2 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Iniciar misión' })).toBeDisabled();
    await page.getByLabel('Modelo del coordinador').fill('claude-opus-5-5');
    await page.getByLabel('Objetivo').fill('Unificar los recibos [permiso] [bloqueo]');
    await page.getByRole('button', { name: 'Iniciar misión' }).click();
    await expect(page.getByRole('heading', { level: 2, name: /Unificar los recibos/ })).toBeVisible();

    await advance(page, 'Unificar los recibos', 3);
    await expect(page.getByRole('region', { name: 'Aprobación pendiente' })).toContainText('El plan v1 espera tu aprobación');
    await page.getByRole('button', { name: 'Ver plan' }).click();
    await expect(page.getByRole('heading', { name: 'Plan v1' })).toBeVisible();
    await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Aprobación pendiente' })).toHaveCount(0);

    await advance(page, 'Unificar los recibos', 1);
    const cards = page.getByRole('region', { name: 'Permisos y preguntas pendientes' });
    await expect(cards).toContainText('cargo test --workspace');
    await cards.getByRole('button', { name: 'Permitir' }).click();
    await expect(cards).toHaveCount(0);

    await advance(page, 'Unificar los recibos', 1);
    const stuck = page.getByRole('region', { name: 'Tarea detenida' });
    await expect(stuck).toContainText('Por qué se detuvo');
    await expect(stuck).toContainText('el turno terminó sin texto final');
    await expect(stuck).toContainText('1 tarea espera');
    await stuck.getByRole('button', { name: 'Acciones' }).click();
    const actions = page.getByRole('region', { name: 'Acciones de la tarea' });
    await expect(actions).toBeFocused();
    await actions.getByRole('button', { name: 'reintentar con indicaciones' }).click();
    await actions.getByLabel('Indicaciones para el reintento').fill('termina con un resumen');
    await actions.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await expect(stuck).toHaveCount(0);

    await advance(page, 'Unificar los recibos', 8);
    await expect(page.getByRole('region', { name: 'Informe final' })).toContainText('Informe conjunto');
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeDisabled();
  });

  test('cerrar a mano una tarea exige el resumen y la confirmación', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Auditar dependencias/ }).click();
    const stuck = page.getByRole('region', { name: 'Tarea detenida' });
    await stuck.getByRole('button', { name: 'Acciones' }).click();
    const actions = page.getByRole('region', { name: 'Acciones de la tarea' });
    await actions.getByRole('button', { name: 'saltar tarea' }).click();
    const submit = actions.getByRole('button', { name: 'Saltar tarea', exact: true });
    await expect(submit).toBeDisabled();
    await actions.getByLabel('Por qué se salta').fill('no aplica a este proyecto');
    await expect(submit).toBeDisabled();
    await actions.getByLabel(/Confirmo que revisé/).check();
    await submit.click();
    await expect(page.getByRole('region', { name: 'Tarea detenida' })).toHaveCount(0);
    await expect(page.getByText(/Cerrada a mano · no aplica/)).toBeVisible();
  });

  test('pausar, reanudar y cancelar con confirmación', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /contrato de pagos/ }).click();
    await page.getByRole('button', { name: 'Pausar' }).click();
    await expect(page.getByRole('region', { name: 'Misión pausada' })).toBeVisible();
    await page.getByRole('region', { name: 'Misión pausada' }).getByRole('button', { name: 'Reanudar' }).click();
    await expect(page.getByRole('region', { name: 'Misión pausada' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Confirmar cancelación' })).toBeVisible();
    await page.getByRole('button', { name: 'No cancelar' }).click();
    await expect(page.getByRole('button', { name: 'Cancelar', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar cancelación' }).click();
    await expect(page.getByText('cancelada', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeDisabled();
  });

  test('pedir cambios replanifica la misión en aprobación', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Migrar la base de datos/ }).click();
    await page.getByRole('button', { name: 'Pedir cambios' }).click();
    await page.getByLabel('Cambios para el coordinador (replanifica)').fill('añade un plan de vuelta atrás');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Aprobación pendiente' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Etapas de la misión' }).getByRole('listitem').filter({ hasText: 'reparto' })).toHaveAttribute('aria-current', 'step');
  });

  test('una revisión pausada se acepta o se continúa sin replanificar (capacidad followup)', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Pulir el instalador/ }).click();
    const band = page.getByRole('region', { name: 'Revisión pausada' });
    await expect(band).toContainText('El coordinador pide más trabajo');
    await band.getByRole('button', { name: 'Indicar al coordinador' }).click();
    await page.getByLabel(/Indicación para el coordinador/).fill('cubre el actualizador en Windows');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(band).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Eventos de la misión' })).toContainText('indicación al coordinador');
  });

  test('una pregunta del agente exige responder todo antes de enviar', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /contrato de pagos/ }).click();
    await page.getByRole('region', { name: 'Permisos y preguntas pendientes' }).getByRole('button', { name: 'Permitir' }).click();
    await page.evaluate(() => {
      const sim = window.__missionsSim!;
      const mission = [...sim.missions.values()].find((m) => m.objective.includes('contrato de pagos'))!;
      sim.askQuestion(mission.id);
    });
    const cards = page.getByRole('region', { name: 'Permisos y preguntas pendientes' });
    await expect(cards).toContainText('¿Qué política de reintentos usamos?');
    const send = cards.getByRole('button', { name: 'Enviar respuestas' });
    await expect(send).toBeDisabled();
    await cards.getByRole('button', { name: 'Exponencial' }).click();
    await expect(send).toBeDisabled();
    await cards.getByLabel('¿Cuántos reintentos como máximo?').fill('3');
    await send.click();
    await expect(cards).toHaveCount(0);
  });
});

test.describe('detalle de tarea y artefactos', () => {
  test('el detalle explica la tarea, sus dependencias y abre el artefacto completo', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Documentar la API pública/ }).click();
    await page.getByRole('region', { name: 'Carriles' }).getByRole('button', { name: /Implementar el endpoint/ }).click();
    const detail = page.getByRole('tabpanel');
    await expect(detail.getByRole('heading', { level: 3 })).toContainText('Implementar el endpoint');
    await expect(detail.getByRole('region', { name: 'Dependencias' })).toContainText('La esperan');
    await detail.getByRole('button', { name: 'resultado.md' }).click();
    await expect(page.getByRole('region', { name: 'Artefacto resultado.md' })).toContainText('Resultado de api');
    await page.getByRole('button', { name: 'Volver a la tarea' }).click();
    await expect(detail.getByRole('heading', { level: 3 })).toBeVisible();
  });

  test('las flechas mueven el foco entre chips y la selección resalta dependencias', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Auditar dependencias/ }).click();
    const lanes = page.getByRole('region', { name: 'Carriles' });
    const web = lanes.getByRole('button', { name: /Adaptar el cliente/ });
    await web.click();
    await expect(web).toHaveAttribute('aria-pressed', 'true');
    // El chip bloqueado nombra a su dependencia en el texto accesible: se ancla el nombre al inicio.
    const endpoint = lanes.getByRole('button', { name: /^Implementar el endpoint/ });
    await expect(endpoint).toHaveAttribute('data-relation', 'dependency');
    await page.keyboard.press('ArrowUp');
    await expect(endpoint).toBeFocused();
  });
});

test.describe('equipos', () => {
  test('crear un equipo valida antes de enviar y lo guarda', async ({ page }) => {
    await openMissions(page);
    await page.keyboard.press('e');
    await expect(page.getByRole('heading', { name: 'Equipos', level: 2 })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Miembros de Pagos' })).toContainText('api-pagos');
    await page.getByRole('button', { name: 'Nuevo equipo' }).click();
    await page.getByRole('button', { name: 'Guardar equipo' }).click();
    await expect(page.getByRole('alert', { name: 'Qué falta' })).toContainText('usa una ruta absoluta');
    await page.getByLabel('Nombre del equipo').fill('Soporte');
    await page.getByLabel('Proyecto', { exact: true }).fill('/home/wiwo/vacio/agent-control');
    await page.getByLabel('Modelo', { exact: true }).fill('claude-sonnet-5-5');
    await page.getByRole('button', { name: 'Añadir miembro' }).click();
    await expect(page.getByText('Miembro 2')).toBeVisible();
    await page.getByRole('button', { name: /Quitar/ }).last().click();
    await page.getByRole('button', { name: 'Guardar equipo' }).click();
    await expect(page.getByRole('heading', { name: 'Soporte', level: 3 })).toBeVisible();
  });

  test('un error del servicio se muestra sin perder lo escrito', async ({ page }) => {
    await openMissions(page);
    await page.getByRole('button', { name: /Nueva misión/ }).click();
    await page.getByLabel('Modelo del coordinador').fill('modelo');
    await page.getByLabel('Objetivo').fill('x');
    await page.evaluate(() => {
      const sim = window.__missionsSim!;
      const original = sim.handle.bind(sim);
      sim.handle = (cmd, args) => {
        if (cmd === 'mission_start') throw new Error('servicio no disponible');
        return original(cmd, args);
      };
    });
    await page.getByRole('button', { name: 'Iniciar misión' }).click();
    await expect(page.getByRole('alert')).toContainText('servicio no disponible');
    await expect(page.getByLabel('Objetivo')).toHaveValue('x');
  });
});

test.describe('diseño en las cuatro pieles', () => {
  const SCENES: [string, (page: Page) => Promise<void>][] = [
    ['resumen', async () => {}],
    ['permiso', async (page) => { await page.getByRole('button', { name: /contrato de pagos/ }).click(); }],
    ['detenida', async (page) => { await page.getByRole('button', { name: /Auditar dependencias/ }).click(); }],
    ['aprobación', async (page) => { await page.getByRole('button', { name: /Migrar la base de datos/ }).click(); }],
    ['lista', async (page) => { await page.getByRole('button', { name: /Documentar la API pública/ }).click(); }],
    ['revisión', async (page) => { await page.getByRole('button', { name: /Pulir el instalador/ }).click(); }],
    ['equipos', async (page) => { await page.keyboard.press('e'); }],
    ['equipo', async (page) => { await page.keyboard.press('e'); await page.getByRole('button', { name: 'Editar Pagos' }).click(); }],
    ['nueva', async (page) => { await page.keyboard.press('n'); }],
  ];
  for (const skin of SKINS) {
    for (const [name, go] of SCENES) {
      test(`axe y captura ${skin}: ${name}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openMissions(page, { skin });
        await go(page);
        await page.waitForTimeout(150);
        expect(await serious(page)).toEqual([]);
        await page.screenshot({ path: `${DIR}/misiones-${skin}-${name}.png`, animations: 'disabled' });
      });
    }
  }

  test('en pantalla estrecha carriles y panel se alternan', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await openMissions(page);
    await page.getByRole('button', { name: /contrato de pagos/ }).click();
    await expect(page.getByRole('region', { name: 'Carriles' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Detalle de la misión' })).toBeHidden();
    await page.getByRole('button', { name: /^Panel/ }).click();
    await expect(page.getByRole('region', { name: 'Detalle de la misión' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Carriles' })).toBeHidden();
  });
});
