/** Limpieza de worktrees desde el diálogo Alt+W: solo se marcan los removibles y el retiro usa el token de la simulación. */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

/**
 * Abre el diálogo de worktrees con la tecla Alt+W.
 *
 * @param page página con la maqueta lista.
 * @returns el diálogo.
 */
async function openWorktrees(page: Page) {
  await page.keyboard.press('Alt+w');
  const dialog = page.getByRole('dialog', { name: 'Worktrees del proyecto' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('el worktree sucio no se puede marcar y enseña su motivo', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
  const dialog = await openWorktrees(page);
  const list = dialog.getByRole('list', { name: 'Worktrees a retirar' });
  await expect(list.getByRole('checkbox', { name: 'feat/hecha' })).toBeEnabled();
  const dirty = list.getByRole('checkbox', { name: 'feat/pendiente' });
  await expect(dirty).toBeDisabled();
  await expect(list).toContainText('tiene 1 archivos con cambios o sin seguimiento');
  await expect(list.getByRole('checkbox', { name: 'master' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /^Retirar/ })).toBeDisabled();
});

test('los worktrees con archivos ignorados o sin commits propios no se pueden marcar y enseñan su motivo', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
  const dialog = await openWorktrees(page);
  const list = dialog.getByRole('list', { name: 'Worktrees a retirar' });
  await expect(dialog).toContainText('sin cambios ni archivos ignorados, con commits propios');
  await expect(list.getByRole('checkbox', { name: 'feat/ignorados' })).toBeDisabled();
  await expect(list.getByRole('checkbox', { name: 'feat/vacia' })).toBeDisabled();
  await expect(list).toContainText('archivos ignorados que se perderían');
  await expect(list).toContainText('sin commits propios');
});

test('confirmar retira el worktree marcado y enseña el resultado', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
  const dialog = await openWorktrees(page);
  const list = dialog.getByRole('list', { name: 'Worktrees a retirar' });
  await list.getByRole('checkbox', { name: 'feat/hecha' }).check();
  const confirm = dialog.getByRole('button', { name: 'Retirar 1 worktree' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  const results = dialog.getByRole('list', { name: 'Resultado de la limpieza' });
  await expect(results).toContainText('Retirado · rama borrada');
  await expect(list.getByRole('checkbox', { name: 'feat/hecha' })).toHaveCount(0);
  await expect(list.getByRole('checkbox', { name: 'feat/pendiente' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /^Retirar/ })).toBeDisabled();
});

test('con un servicio sin la capacidad el botón queda inactivo y explica por qué', async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none', legacy: '1' });
  const dialog = await openWorktrees(page);
  await expect(dialog.getByRole('status').filter({ hasText: 'no puede limpiar worktrees' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Retirar/ })).toBeDisabled();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
});
