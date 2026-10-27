/** Planes (F8): ver, abrir, implementar con y/i/Enter solo en la sesión propia, pedir cambios y conflictos de revisión. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';
import { callsOf, installServiceStub, sessionCommands, type OwnPlan } from './service-stub.ts';

const OWN: OwnPlan = { session: 's3', markdown: '# Plan de esta sesión\n\n- [ ] Paso uno\n- [ ] Paso dos', path: null };

/** Abre la app con la sesión s3 (idle, proyecto agent-team-claude) activa y el visor de planes (F8). */
async function openPlans(page: Page, options: Parameters<typeof installServiceStub>[1] = { ownPlan: OWN }, skin = 'tui'): Promise<void> {
  await openApp(page, { stream: 'off', motion: 'none', skin });
  await page.keyboard.press('Alt+3');
  await installServiceStub(page, options);
  await page.keyboard.press('F8');
  await expect(page.getByRole('button', { name: 'Planes' })).toHaveAttribute('aria-pressed', 'true');
}

const viewer = (page: Page) => page.getByRole('region', { name: 'Visor de plan' });
const list = (page: Page) => page.getByRole('navigation', { name: 'Planes' });

async function revisionOf(page: Page, session: string): Promise<number> {
  return page.evaluate(async (id) => {
    const ipc = (window as unknown as { __mockIpc: { call(c: string, a: unknown): Promise<{ summary: { revision: number } }> } }).__mockIpc;
    return (await ipc.call('sessions_snapshot', { session: id })).summary.revision;
  }, session);
}

test.describe('planes', () => {
  test('lista el plan de esta sesión primero y los guardados con su origen', async ({ page }) => {
    await openPlans(page);
    const rows = list(page).getByRole('button');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('Plan de esta sesión');
    await expect(rows.first()).toContainText('Esta sesión');
    await expect(rows.first()).toHaveAttribute('aria-current', 'true');
    await expect(rows.nth(1)).toContainText('Transporte y supervisor');
    await expect(rows.nth(1)).toContainText('cursor');
    await expect(rows.nth(2)).toContainText('claude');
    await expect(page.getByRole('heading', { name: 'Plan de esta sesión', level: 3 })).toBeVisible();
    await expect(viewer(page).locator('#plan-hint')).toContainText('Solo se implementa un plan de esta sesión');
  });

  test('la búsqueda filtra por título y origen', async ({ page }) => {
    await openPlans(page);
    await page.getByRole('searchbox', { name: 'Buscar planes' }).fill('ajustes');
    await expect(list(page).getByRole('button')).toHaveCount(1);
    await expect(list(page).getByRole('button').first()).toContainText('Biblioteca y ajustes');
    await page.getByRole('searchbox', { name: 'Buscar planes' }).fill('zzz');
    await expect(page.getByText('Nada coincide con la búsqueda.')).toBeVisible();
  });

  for (const key of ['y', 'i', 'Enter']) {
    test(`${key} implementa el plan de esta sesión con la revisión vigente y sin cargar archivos`, async ({ page }) => {
      await openPlans(page);
      const revision = await revisionOf(page, 's3');
      await viewer(page).focus();
      await page.keyboard.press(key);
      await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeHidden();
      expect(await sessionCommands(page)).toEqual([{ type: 'implement_plan', data: { session: 's3', expected_revision: revision } }]);
    });
  }

  test('un plan de la lista se abre en la sesión (LoadPlan) y se implementa con la revisión releída', async ({ page }) => {
    await openPlans(page);
    await list(page).getByRole('button', { name: /Transporte y supervisor/ }).click();
    await expect(viewer(page)).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Plan: transporte y supervisor' })).toBeVisible();
    const revision = await revisionOf(page, 's3');
    await page.keyboard.press('y');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeHidden();
    expect(await sessionCommands(page)).toEqual([
      { type: 'load_plan', data: { session: 's3', path: 'plans/transporte-y-supervisor.md' } },
      { type: 'implement_plan', data: { session: 's3', expected_revision: revision } },
    ]);
  });

  test('con el foco en un botón, en el buscador o en el texto, y no en el visor, las letras no implementan', async ({ page }) => {
    await openPlans(page);
    await page.getByRole('searchbox', { name: 'Buscar planes' }).focus();
    await page.keyboard.type('yi');
    await page.getByRole('button', { name: /Pedir cambios/ }).focus();
    await page.keyboard.press('y');
    await page.keyboard.press('i');
    expect(await sessionCommands(page)).toEqual([]);
    await expect(page.getByRole('searchbox', { name: 'Buscar planes' })).toHaveValue('yi');
  });

  test('si la sesión está ocupada no se implementa y se dice por qué', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', skin: 'tui' });
    await installServiceStub(page, { ownPlan: { ...OWN, session: 's1' } });
    await page.keyboard.press('F8');
    await expect(viewer(page).locator('#plan-hint')).toContainText('Espera a que termine el turno');
    await expect(page.getByRole('button', { name: /Implementar/ })).toBeDisabled();
    await viewer(page).focus();
    await page.keyboard.press('y');
    expect(await sessionCommands(page)).toEqual([]);
  });

  test('al cambiar a una sesión de otro proyecto la lista se recarga para su carpeta y no queda nada implementable del anterior', async ({ page }) => {
    await openPlans(page);
    await list(page).getByRole('button', { name: /Transporte y supervisor/ }).click();
    await expect(page.getByRole('heading', { name: 'Plan: transporte y supervisor' })).toBeVisible();
    await page.keyboard.press('Alt+4');
    await expect(list(page).getByRole('button', { name: /Plan de esta sesión/ })).toHaveCount(0);
    const cwds = (await callsOf(page, 'plans_list')).map((a) => a.cwd as string);
    expect(new Set(cwds).size).toBe(2);
    expect(cwds.at(-1)).toContain('primeros-pueblos');
    await viewer(page).focus();
    await page.keyboard.press('y');
    const commands = await sessionCommands(page);
    expect(commands.filter((c) => c.type === 'load_plan' && c.data.session !== 's4')).toEqual([]);
    expect(commands.every((c) => (c.data as { session: string }).session === 's4')).toBe(true);
  });

  test('un conflicto de revisión avisa, no navega y permite recargar', async ({ page }) => {
    await openPlans(page, {
      ownPlan: OWN,
      commandErrors: { implement_plan: { code: 'conflict', message: 'el plan o la sesión cambió; revisa la versión actual antes de implementar' } },
    });
    await viewer(page).focus();
    await page.keyboard.press('y');
    const alert = page.getByRole('alert').filter({ hasText: 'el plan o la sesión cambió' });
    await expect(alert).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible();
    await alert.getByRole('button', { name: 'Recargar' }).click();
    await expect(alert).toBeHidden();
    await viewer(page).focus();
    await page.keyboard.press('y');
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeHidden();
  });

  test('d y «Pedir cambios» envían el texto al agente de esta sesión', async ({ page }) => {
    await openPlans(page);
    await viewer(page).focus();
    await page.keyboard.press('d');
    const box = page.getByRole('textbox', { name: 'Qué debe cambiar en el plan' });
    await expect(box).toBeVisible();
    await box.fill('separa la migración en dos fases');
    await page.getByRole('button', { name: 'Enviar al agente' }).click();
    await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeHidden();
    const sent = (await sessionCommands(page)).filter((c) => c.type === 'send');
    expect(sent).toEqual([{ type: 'send', data: { session: 's3', text: 'Cambios al plan: separa la migración en dos fases', attachments: [] } }]);
  });

  test('sin plan propio la lista solo muestra los guardados y se elige el primero', async ({ page }) => {
    await openPlans(page, {});
    await expect(list(page).getByRole('button')).toHaveCount(2);
    await expect(list(page).getByRole('button').first()).toHaveAttribute('aria-current', 'true');
    await expect(list(page).getByText('Esta sesión')).toHaveCount(0);
  });
});
