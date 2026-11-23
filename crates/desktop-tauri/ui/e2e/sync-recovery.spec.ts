import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

/** Omite datos del canal de la sesión principal antes de que el runtime reciba su primera copia. */
async function omitSnapshots(page: Page, kind: 'panels' | 'chat', count: number): Promise<void> {
  await page.addInitScript(({ initialCount, kind: missing }) => {
    type Message = { type: string; data?: { session?: string; snapshot?: Record<string, unknown> } };
    type Mock = {
      start: (receive: (message: Message) => void) => Promise<() => void>;
      releaseSnapshots?: () => void;
    };
    let mock: Mock | undefined;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (next: Mock) => {
        mock = next;
        let remaining = initialCount;
        const start = next.start.bind(next);
        next.start = (receive) => start((message) => {
          const snapshot = message.data?.snapshot;
          if (message.type !== 'delta' || message.data?.session !== 's1' || !snapshot || remaining === 0 || (missing === 'panels' && !('panels' in snapshot))) {
            receive(message);
            return;
          }
          if (remaining > 0) remaining -= 1;
          if (missing === 'chat') return;
          const withoutPanels = { ...snapshot };
          delete withoutPanels.panels;
          receive({ ...message, data: { ...message.data, snapshot: withoutPanels } });
        });
        next.releaseSnapshots = () => { remaining = 0; };
      },
    });
  }, { initialCount: count, kind });
}

test('un panel omitido de forma persistente muestra un error y Reintentar lo recupera', async ({ page }) => {
  await omitSnapshots(page, 'panels', -1);
  await openApp(page, { stream: 'off', motion: 'none' });

  await expect(page.locator('.chat .vlist')).toBeVisible();
  await expect(page.locator('.side').getByLabel('Cargando el panel')).toBeVisible();
  const failure = page.locator('.side [role="alert"]');
  await expect(failure).toContainText('No se pudo cargar el panel', { timeout: 18_000 });
  await page.evaluate(() => {
    (window as unknown as { __mockIpc: { releaseSnapshots: () => void } }).__mockIpc.releaseSnapshots();
  });
  await failure.getByRole('button', { name: 'Reintentar' }).click();

  await expect(failure).toHaveCount(0);
  await expect(page.locator('.side [data-box="activity"]')).toBeVisible();
  await expect(page.locator('.chat .vlist')).toBeVisible();
});

test('un panel omitido en la primera copia llega con la recuperación automática', async ({ page }) => {
  await omitSnapshots(page, 'panels', 1);
  await openApp(page, { stream: 'off', motion: 'none' });

  await expect(page.locator('.chat .vlist')).toBeVisible();
  await expect(page.locator('.side').getByLabel('Cargando el panel')).toBeVisible();
  await expect(page.locator('.side [data-box="activity"]')).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('.side [role="alert"]')).toHaveCount(0);
});

test('una conversación omitida permite reintentar sin presentarla como vacía', async ({ page }) => {
  await omitSnapshots(page, 'chat', -1);
  await page.goto('/?stream=off&motion=none');

  await expect(page.locator('.chat').getByLabel('Cargando la conversación')).toBeVisible();
  await expect(page.locator('.chat__empty')).toHaveCount(0);
  const failure = page.locator('.chat__failure[role="alert"]');
  await expect(failure).toContainText('No se pudo cargar la conversación', { timeout: 18_000 });
  await page.evaluate(() => {
    (window as unknown as { __mockIpc: { releaseSnapshots: () => void } }).__mockIpc.releaseSnapshots();
  });
  await failure.getByRole('button', { name: 'Reintentar' }).click();

  await expect(failure).toHaveCount(0);
  await expect(page.locator('.chat .vlist')).toBeVisible();
  await expect(page.locator('.chat__empty')).toHaveCount(0);
});

test('una selección inicial fallida recupera chat y panel sin cambiar de pestaña', async ({ page }) => {
  await page.addInitScript(() => {
    type Mock = {
      call: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      calls: { cmd: string; args: Record<string, unknown> }[];
      failedSelections?: number;
    };
    let mock: Mock | undefined;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (next: Mock) => {
        mock = next;
        next.failedSelections = 0;
        const call = next.call.bind(next);
        next.call = (cmd, args) => {
          if (cmd === 'set_visible_session' && args?.session === 's1' && next.failedSelections === 0) {
            next.failedSelections = 1;
            return Promise.reject(new Error('selección inicial interrumpida'));
          }
          return call(cmd, args);
        };
      },
    });
  });
  await page.goto('/?stream=off&motion=none');

  const activeTab = page.locator('.tab[data-active="true"]');
  await expect(activeTab).toContainText('escritorio tauri');
  await expect(page.locator('.chat').getByLabel('Cargando la conversación')).toBeVisible();
  await expect(page.locator('.chat .vlist')).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('.side [data-box="activity"]')).toBeVisible();
  await expect(activeTab).toContainText('escritorio tauri');
  const selections = await page.evaluate(() => {
    const mock = (window as unknown as { __mockIpc: { failedSelections: number; calls: { cmd: string; args: { session?: string } }[] } }).__mockIpc;
    return {
      failed: mock.failedSelections,
      succeeded: mock.calls.filter((entry) => entry.cmd === 'set_visible_session' && entry.args.session === 's1').length,
      other: mock.calls.filter((entry) => entry.cmd === 'set_visible_session' && entry.args.session !== 's1').length,
    };
  });
  expect(selections.failed).toBe(1);
  expect(selections.succeeded).toBeGreaterThanOrEqual(1);
  expect(selections.other).toBe(0);
});
