/** F7: interfaz de macros contra el servidor simulado: barra, vista previa, confirmación, paleta y editor. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const composer = (page: Page) => page.getByLabel('Mensaje para el agente');

/** Órdenes `send` que recibió el servidor simulado. */
async function sends(page: Page): Promise<number> {
  return page.evaluate(() => {
    const ipc = (window as unknown as { __mockIpc: { calls: { cmd: string; args: { command?: { type: string } } }[] } }).__mockIpc;
    return ipc.calls.filter((c) => c.cmd === 'session_command' && c.args.command?.type === 'send').length;
  });
}

/** Abre la lista del chip «Macros» de la bandeja. */
async function openBar(page: Page) {
  await page.getByRole('button', { name: 'Macros', exact: true }).click();
  const list = page.getByRole('group', { name: 'Macros' });
  await expect(list).toBeVisible();
  return list;
}

test.beforeEach(async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
});

test('Planificar abre una sesión y rellena el compositor sin enviar nada', async ({ page }) => {
  const before = await page.locator('.tab').count();
  const list = await openBar(page);
  await list.getByRole('button', { name: /^Planificar/ }).click();
  await expect(page.locator('.tab')).toHaveCount(before + 1);
  await expect(composer(page)).toHaveValue(/Planifica la tarea siguiente en el proyecto/);
  await expect(composer(page)).toBeFocused();
  expect(await sends(page)).toBe(0);
});

test('un paso destructivo muestra qué hace y no corre si se cancela', async ({ page }) => {
  const list = await openBar(page);
  await list.getByRole('button', { name: /^Limpiar ramas fusionadas/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar macro' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Destructivo', { exact: true })).toBeVisible();
  await expect(dialog.locator('code', { hasText: 'git branch --merged' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#tray-terminal')).toHaveCount(0);
});

test('Ctrl K lista las macros y una se ejecuta desde la paleta', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Buscar comando' }).fill('macro');
  const options = page.getByRole('option');
  await expect(options.filter({ hasText: 'Macro: Planificar' })).toHaveCount(1);
  await expect(options.filter({ hasText: 'Macro: Revisar la rama' })).toHaveCount(1);
  await expect(options.filter({ hasText: 'Gestionar macros…' })).toHaveCount(1);
  await options.filter({ hasText: 'Macro: Planificar' }).click();
  await expect(composer(page)).toHaveValue(/Planifica la tarea/);
});

test('el editor guarda una macro propia y la deja en la paleta y en la barra', async ({ page }) => {
  const list = await openBar(page);
  await list.getByRole('button', { name: 'Gestionar macros…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Macros' });
  await dialog.getByRole('button', { name: 'Nueva macro' }).click();
  const edit = page.getByRole('dialog', { name: 'Nueva macro' });
  await edit.getByRole('button', { name: 'Guardar macro' }).click();
  await expect(edit.getByRole('alert')).toContainText('falta el nombre');
  await edit.getByLabel('Nombre', { exact: true }).fill('Saludo');
  await edit.getByRole('textbox', { name: 'Prompt' }).fill('Hola desde {proyecto}');
  await edit.getByRole('button', { name: 'Guardar macro' }).click();
  const saved = page.getByRole('dialog', { name: 'Macros' });
  await expect(saved.getByRole('listitem').filter({ hasText: 'Saludo' })).toContainText('Propia');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Buscar comando' }).fill('saludo');
  await page.getByRole('option').filter({ hasText: 'Macro: Saludo' }).click();
  await expect(composer(page)).toHaveValue(/^Hola desde \S+/);
  expect(await sends(page)).toBe(0);
});
