import { expect, test, type Page } from '@playwright/test';
import type { ChatItem } from '../src/lib/types.ts';
import { openApp } from './helpers.ts';
import { installServiceStub, sessionCommands } from './service-stub.ts';

interface ShipMock {
  call(cmd: string, args: { command?: { type: string } }): Promise<unknown>;
  stopStream(): void;
  append(session: string, item: ChatItem): void;
  setStatus(session: string, status: string): void;
}

/** Abre una sesión libre y mantiene el turno activo hasta que la prueba entrega el resultado. */
async function openShip(page: Page, motion = 'none'): Promise<void> {
  await openApp(page, { stream: 'off', motion });
  await page.keyboard.press('Alt+3');
  await expect(page.getByRole('button', { name: 'Ship it', exact: true })).toBeEnabled();
  await page.evaluate(() => {
    const ipc = (window as unknown as { __mockIpc: ShipMock }).__mockIpc;
    const call = ipc.call.bind(ipc);
    ipc.call = async (cmd, args) => {
      const result = await call(cmd, args);
      if (cmd === 'session_command' && args.command?.type === 'send') {
        ipc.stopStream();
        ipc.setStatus('s3', 'busy');
      }
      return result;
    };
  });
}

/** Entrega la respuesta final por el mismo historial y estado que consume la app. */
async function finishShip(page: Page, status: 'success' | 'failure' | 'missing'): Promise<void> {
  const command = (await sessionCommands(page)).find((c) => c.type === 'send');
  const id = String(command?.data.text).match(/"ship_id":\s*"([^"]+)"/)?.[1];
  expect(id).toBeTruthy();
  await page.evaluate(({ id, status }) => {
    const ipc = (window as unknown as { __mockIpc: ShipMock }).__mockIpc;
    ipc.append('s3', { Assistant: status === 'missing' ? 'He terminado.' : JSON.stringify({ ship_id: id, status, detail: status === 'success' ? 'Deploy verificado en el destino.' : 'El proveedor rechazó el despliegue.' }) });
    ipc.setStatus('s3', 'idle');
  }, { id, status });
}

test('Ship it conserva el borrador, evita duplicados y despega al confirmar', async ({ page }, info) => {
  await openShip(page, 'full');
  await page.getByLabel('Mensaje para el agente').fill('Mi borrador');
  await page.getByRole('button', { name: 'Ship it', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Lanzamiento del despliegue' });
  await expect(panel).toHaveAttribute('data-phase', 'checking');
  await expect(page.getByLabel('Mensaje para el agente')).toHaveValue('Mi borrador');
  await page.getByRole('button', { name: 'Lanzamiento en curso', exact: true }).click();
  await page.getByRole('button', { name: 'Lanzamiento en curso', exact: true }).click();
  expect((await sessionCommands(page)).filter((c) => c.type === 'send')).toHaveLength(1);
  expect((await sessionCommands(page)).find((c) => c.type === 'send')?.data.attachments).toEqual([]);
  await page.screenshot({ path: info.outputPath('ship-preparing.png') });
  await finishShip(page, 'success');
  await expect(panel).toHaveAttribute('data-phase', 'success');
  await expect(panel.getByRole('status')).toHaveText('¡Despliegue confirmado!');
  await expect(panel.locator('.ship__rocket')).toHaveCSS('animation-name', /ship-lift$/);
});

test('el fallo desarma el cohete y permite un nuevo intento', async ({ page }, info) => {
  await openShip(page, 'full');
  await page.getByRole('button', { name: 'Ship it', exact: true }).click();
  await finishShip(page, 'failure');
  const panel = page.getByRole('region', { name: 'Lanzamiento del despliegue' });
  await expect(panel).toHaveAttribute('data-phase', 'failure');
  await expect(panel).toContainText('El proveedor rechazó el despliegue.');
  await expect(panel.locator('.ship__burst')).toHaveCSS('animation-name', /ship-burst$/);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: info.outputPath('ship-failure.png') });
  await panel.getByRole('button', { name: 'Reintentar' }).click();
  await expect(panel).toHaveAttribute('data-phase', 'checking');
  expect((await sessionCommands(page)).filter((c) => c.type === 'send')).toHaveLength(2);
});

test('cambiar de sesión conserva el intento y no celebra una respuesta sin confirmación', async ({ page }) => {
  await openShip(page);
  await page.getByRole('button', { name: 'Ship it', exact: true }).click();
  await page.keyboard.press('Alt+1');
  await expect(page.getByRole('region', { name: 'Lanzamiento del despliegue' })).toBeHidden();
  await page.keyboard.press('Alt+3');
  await finishShip(page, 'missing');
  const toggle = page.getByRole('button', { name: 'Ship it', exact: true });
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  const panel = page.getByRole('region', { name: 'Lanzamiento del despliegue' });
  await expect(panel).toHaveAttribute('data-phase', 'unconfirmed');
  await expect(panel).toContainText('El agente terminó sin confirmar');
  await expect(panel.locator('.ship__rocket')).toHaveCSS('animation-name', 'none');
});

test('un envío rechazado muestra fallo sin perder el borrador', async ({ page }) => {
  await openShip(page);
  await installServiceStub(page, { commandErrors: { send: { code: 'unavailable', message: 'Servicio no disponible' } } });
  await page.getByLabel('Mensaje para el agente').fill('Conservar');
  await page.getByRole('button', { name: 'Ship it', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Lanzamiento del despliegue' })).toHaveAttribute('data-phase', 'failure');
  await expect(page.getByLabel('Mensaje para el agente')).toHaveValue('Conservar');
});
