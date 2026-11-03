/**
 * Error al crear una sesión: se traduce a un mensaje humano, se ve dentro del diálogo modal (que tapa los avisos) y
 * conserva el detalle técnico como texto secundario. Los avisos globales entran en la capa superior y quedan sobre el modal.
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const RAW = 'No such file or directory (os error 2)';

/** Hace que `session_command` falle con ese texto. */
async function rejectCommands(page: Page, message: string): Promise<void> {
  await page.evaluate((text) => {
    const ipc = (window as unknown as { __mockIpc: { call: (cmd: string, ...a: unknown[]) => Promise<unknown> } }).__mockIpc;
    const original = ipc.call.bind(ipc);
    ipc.call = (cmd, ...args) => (cmd === 'session_command' ? Promise.reject(new Error(text)) : original(cmd, ...args));
  }, message);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { stream: 'off', motion: 'none' });
});

test('un ejecutable ausente se explica dentro del diálogo, con el detalle técnico aparte', async ({ page }) => {
  await rejectCommands(page, RAW);
  await page.keyboard.press('F2');
  const launcher = page.getByRole('dialog', { name: 'Nueva sesión' });
  await expect(launcher).toBeVisible();
  await launcher.getByRole('button', { name: /Nueva sesión con Claude/ }).click();
  const alert = launcher.getByRole('alert').filter({ hasText: 'No se encontró el ejecutable de claude' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(RAW);
  await expect(launcher).toBeVisible();
  await expect(page.locator('.notice')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/launcher-error.png' });
});

test('el anfitrión de avisos entra en la capa superior, visible sobre un diálogo modal', async ({ page }) => {
  await page.keyboard.press('F2');
  await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
  await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('.notice-host')!;
    host.insertAdjacentHTML('beforeend', '<div class="notice" style="padding:12px">Aviso de prueba</div>');
    host.showPopover();
  });
  await expect(page.locator('.notice-host')).toBeVisible();
  await page.screenshot({ path: 'test-results/notice-over-modal.png' });
});
