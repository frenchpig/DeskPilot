/** Ajustes del servicio (Alt+S): catálogo, vista previa, riesgo, restaurar, conflicto de revisión y verificación de la instalación. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';
import { callsOf, externalEdit, installServiceStub, stubState } from './service-stub.ts';

async function openSettings(page: Page, skin = 'tui'): Promise<void> {
  await openApp(page, { stream: 'off', motion: 'none', skin });
  await installServiceStub(page);
  await page.keyboard.press('Alt+s');
  await expect(page.getByRole('heading', { name: 'Ajustes', level: 2 })).toBeVisible();
  await expect(page.locator('[data-field="sessions.orchestrator"]')).toBeVisible();
}

const row = (page: Page, id: string) => page.locator(`[data-field="${id}"]`);
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name });

test.describe('ajustes', () => {
  test('Alt+S abre los ajustes con el catálogo por secciones y la ruta del perfil', async ({ page }) => {
    await openSettings(page);
    await expect(page.getByText('/home/ada/.config/agent-team-claude/config.toml')).toBeVisible();
    const names = (await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button').allTextContents()).map((n) => n.trim());
    expect(names).toEqual(['Sesiones', 'Claude', 'Codex', 'Cursor', 'Interfaz', 'Panel', 'Colores', 'Atajos', 'Permisos', 'Instalación']);
    await section(page, 'Claude').click();
    await expect(row(page, 'claude.permission_mode').getByRole('combobox')).toHaveValue('default');
    await expect(row(page, 'claude.max_sessions').getByRole('textbox')).toHaveValue('8');
    await expect(row(page, 'claude.mode_cycle').getByRole('checkbox', { name: 'plan' })).toBeChecked();
    await expect(row(page, 'claude.model')).toContainText('Vale para las sesiones nuevas');
    await expect(row(page, 'claude.max_sessions')).toContainText('Se aplica al momento');
  });

  test('buscar cruza secciones y muestra el nombre completo', async ({ page }) => {
    await openSettings(page);
    await page.getByRole('searchbox', { name: 'Buscar un ajuste' }).fill('model');
    await expect(row(page, 'claude.model')).toBeVisible();
    await expect(row(page, 'cursor.model')).toBeVisible();
    await expect(row(page, 'ui.notify')).toHaveCount(0);
    await page.getByRole('searchbox', { name: 'Buscar un ajuste' }).fill('nada de nada');
    await expect(page.getByText('Ningún ajuste coincide con la búsqueda.')).toBeVisible();
  });

  test('editar y guardar: vista previa y guardado con la revisión leída, y lo dice al aplicarse', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Claude').click();
    const input = row(page, 'claude.max_sessions').getByRole('textbox');
    await input.fill('12');
    await expect(row(page, 'claude.max_sessions')).toContainText('Sin guardar');
    await expect(section(page, 'Claude').getByRole('img', { name: '1 sin guardar' })).toBeVisible();
    await input.press('Enter');
    await expect(page.getByText('claude.max_sessions guardado. Se aplica al momento.')).toBeVisible();
    await expect(row(page, 'claude.max_sessions')).toContainText('Modificada');
    const saves = await callsOf(page, 'settings_save');
    expect(saves).toEqual([expect.objectContaining({ section: 'claude', key: 'max_sessions', text: '12', revision: 'rev-1', confirm_risk: false })]);
    expect((await callsOf(page, 'settings_preview')).length).toBe(1);
  });

  test('un valor inválido muestra el motivo del servicio y no guarda', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Claude').click();
    const input = row(page, 'claude.max_sessions').getByRole('textbox');
    await input.fill('muchas');
    await input.press('Enter');
    await expect(row(page, 'claude.max_sessions').getByRole('alert')).toHaveText('«muchas» no es un número entero');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await stubState(page)).saves).toBe(0);
  });

  test('un cambio que quita protecciones pide confirmación explícita antes de guardar', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Claude').click();
    await row(page, 'claude.permission_mode').getByRole('combobox').selectOption('bypassPermissions');
    await row(page, 'claude.permission_mode').getByRole('button', { name: 'Guardar' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Este cambio quita protecciones' });
    await expect(dialog).toContainText('quita las protecciones del agente');
    expect((await stubState(page)).saves).toBe(0);
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    expect((await stubState(page)).saves).toBe(0);
    await row(page, 'claude.permission_mode').getByRole('button', { name: 'Guardar' }).click();
    await page.getByRole('button', { name: 'Confirmar y guardar' }).click();
    await expect(page.getByText('claude.permission_mode guardado. Vale para las sesiones nuevas.')).toBeVisible();
    expect((await callsOf(page, 'settings_save')).at(-1)).toMatchObject({ confirm_risk: true, text: 'bypassPermissions' });
  });

  test('restaurar vuelve al valor por defecto', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Interfaz').click();
    await row(page, 'ui.notify').getByRole('combobox').selectOption('off');
    await row(page, 'ui.notify').getByRole('button', { name: 'Guardar' }).click();
    await expect(row(page, 'ui.notify')).toContainText('Modificada');
    await row(page, 'ui.notify').getByRole('button', { name: /Restaurar ui.notify/ }).click();
    await expect(row(page, 'ui.notify').getByRole('combobox')).toHaveValue('bell');
    await expect(row(page, 'ui.notify')).not.toContainText('Modificada');
  });

  test('si el archivo cambió fuera de la app no se sobrescribe: se muestran ambas versiones y se elige', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Claude').click();
    const input = row(page, 'claude.max_sessions').getByRole('textbox');
    await input.fill('12');
    await externalEdit(page, 'claude', 'max_sessions', '5');
    await input.press('Enter');
    const alert = page.getByRole('alert').filter({ hasText: 'El archivo cambió fuera de la app' });
    await expect(alert).toContainText('ahora vale 5');
    await expect(alert).toContainText('Tu cambio era 12');
    expect((await stubState(page)).saves).toBe(0);
    await alert.getByRole('button', { name: 'Guardar el mío' }).click();
    await expect(page.getByText('claude.max_sessions guardado.')).toBeVisible();
    await expect(row(page, 'claude.max_sessions').getByRole('textbox')).toHaveValue('12');
    await expect(alert).toBeHidden();
  });

  test('aceptar la versión ajena descarta el cambio propio', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Interfaz').click();
    const input = row(page, 'ui.busy_tick_ms').getByRole('textbox');
    await input.fill('200');
    await externalEdit(page, 'ui', 'busy_tick_ms', '90');
    await input.press('Enter');
    await page.getByRole('button', { name: 'Quedarme con el nuevo' }).click();
    await expect(input).toHaveValue('90');
    expect((await stubState(page)).saves).toBe(0);
  });

  test('un cambio en Atajos relee el keymap (settings_get tras guardar)', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Atajos').click();
    const before = (await callsOf(page, 'settings_get')).length;
    const input = row(page, 'keys.new_session').getByRole('textbox');
    await input.fill('f9');
    await input.press('Enter');
    await expect(page.getByText('keys.new_session guardado.')).toBeVisible();
    await expect.poll(async () => (await callsOf(page, 'settings_get')).length).toBeGreaterThan(before + 1);
  });

  test('Esc descarta lo escrito en una opción', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Claude').click();
    const input = row(page, 'claude.max_sessions').getByRole('textbox');
    await input.fill('3');
    await input.press('Escape');
    await expect(input).toHaveValue('8');
  });
});

test.describe('instalación', () => {
  test('la verificación solo planifica: no aplica nada sin confirmación explícita', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Instalación').click();
    await expect(page.getByRole('heading', { name: 'Cambios pendientes (2)' })).toBeVisible();
    await expect(page.getByText('pendiente: sincronizar reglas')).toHaveCount(0);
    await expect(page.getByText('sincronizar reglas (2 cambios)')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ajeno, sin tocar' })).toBeVisible();
    expect((await callsOf(page, 'startup_check')).every((a) => a.apply === false)).toBe(true);
    expect((await stubState(page)).startupApplies).toBe(0);
  });

  test('aplicar exige confirmar; cancelar no escribe', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Instalación').click();
    await page.getByRole('button', { name: 'Aplicar los cambios…' }).click();
    const dialog = page.getByRole('alertdialog', { name: '¿Aplicar 2 cambios?' });
    await expect(dialog).toContainText('~/.claude');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    expect((await callsOf(page, 'startup_check')).some((a) => a.apply === true)).toBe(false);
    await page.getByRole('button', { name: 'Aplicar los cambios…' }).click();
    await page.getByRole('button', { name: 'Sí, aplicar los cambios' }).click();
    await expect(page.getByText('Listo: 3 cambios aplicados.')).toBeVisible();
    expect((await stubState(page)).startupApplies).toBe(1);
  });

  test('«Verificar la instalación» de la paleta abre la sección', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', skin: 'tui' });
    await installServiceStub(page);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('verificar la instalacion');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Instalación compartida' })).toBeVisible();
  });
});

test.describe('permisos', () => {
  const scope = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

  test('lista los ámbitos y añade una regla acotada al usuario', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Permisos').click();
    await expect(page.getByRole('heading', { name: 'Permisos', level: 3 })).toBeVisible();
    await expect(scope(page, 'Claude · usuario')).toContainText('Bash(git status:*)');
    await expect(scope(page, 'Claude · proyecto (local)')).toContainText('Se crea al añadir');
    await expect(scope(page, 'Cursor · usuario')).not.toContainText('Preguntar');
    await page.getByLabel('Herramienta').fill('Write');
    await page.getByLabel('Alcance (opcional)').fill('~/.claude/revisiones-merge/aprobada');
    await expect(page.getByText('Permitir Write(~/.claude/revisiones-merge/aprobada) en Claude · usuario')).toBeVisible();
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    await expect(scope(page, 'Claude · usuario')).toContainText('Write(~/.claude/revisiones-merge/aprobada)');
    await expect(page.getByText(/^Añadida «Write.*Se aplica a las sesiones nuevas o reanudadas\.$/)).toBeVisible();
    await expect(page.getByLabel('Herramienta')).toHaveValue('');
  });

  test('una regla amplia exige un segundo clic y quitar pide confirmación', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Permisos').click();
    await page.getByLabel('Herramienta').fill('Bash');
    await page.getByLabel('Alcance (opcional)').fill('*');
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    await expect(page.getByText('«Bash(*)» permite usar Bash en cualquier caso sin preguntar. Pulsa otra vez para confirmarla.')).toBeVisible();
    await expect(scope(page, 'Claude · usuario')).not.toContainText('Bash(*)');
    await page.getByRole('button', { name: 'Añadir de todos modos' }).click();
    await expect(scope(page, 'Claude · usuario')).toContainText('Bash(*)');
    await scope(page, 'Claude · usuario').getByRole('button', { name: 'Quitar Bash(rm -rf:*)' }).click();
    await scope(page, 'Claude · usuario').getByRole('button', { name: 'Quitar', exact: true }).click();
    await expect(scope(page, 'Claude · usuario')).not.toContainText('Bash(rm -rf:*)');
  });

  test('la sintaxis inválida no deja añadir', async ({ page }) => {
    await openSettings(page);
    await section(page, 'Permisos').click();
    await page.getByLabel('Herramienta').fill('Ba sh');
    await expect(page.getByText('«Ba sh» no es un nombre de herramienta válido.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Añadir', exact: true })).toBeDisabled();
  });

  test('/permissions en el chat abre la sección sin enviarlo al agente', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', skin: 'tui' });
    await installServiceStub(page);
    const box = page.getByLabel('Mensaje para el agente');
    await box.fill('/permis');
    await box.press('Enter');
    await expect(box).toHaveValue('/permissions ');
    await box.press('Enter');
    await expect(page.getByRole('heading', { name: 'Permisos', level: 3 })).toBeVisible();
    expect(await callsOf(page, 'session_command')).toEqual([]);
  });
});
