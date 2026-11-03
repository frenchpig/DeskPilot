import { expect, test } from '@playwright/test';
import { chromiumPath } from './browser.ts';

test.use({
  launchOptions: {
    executablePath: chromiumPath(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});

interface FrameDraws {
  batches: number[];
  frames: number;
}

declare global {
  interface Window {
    __workerDraws: FrameDraws;
  }
}

test('personajes WebGL: lotes constantes, crecimiento acotado y retirada completa', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (value: { data: Map<string, { interactions: unknown[] }> }) => {
        mock = value;
        const session = value.data.get('s1');
        if (session) session.interactions = [];
      },
    });
    window.__workerDraws = { batches: [], frames: 0 };
    let current: number[] = [];
    const originalClear = WebGL2RenderingContext.prototype.clear;
    const originalDraw = WebGL2RenderingContext.prototype.drawElementsInstanced;
    WebGL2RenderingContext.prototype.clear = function (mask) {
      window.__workerDraws.batches = current;
      window.__workerDraws.frames += 1;
      current = [];
      return originalClear.call(this, mask);
    };
    WebGL2RenderingContext.prototype.drawElementsInstanced = function (mode, count, type, offset, instances) {
      current.push(instances);
      return originalDraw.call(this, mode, count, type, offset, instances);
    };
  });
  await page.goto('/?stream=off&motion=full&skin=unix&swarm=3');
  await page.waitForSelector('html[data-ready="true"]');
  expect(errors).toEqual([]);
  await expect(page.locator('.fsn')).toHaveAttribute('data-view', '3d');
  await page.locator('.fsn').scrollIntoViewIfNeeded();
  await expect(page.locator('.fsn canvas')).toHaveAttribute('data-agents', '3');
  await expect.poll(() => page.evaluate(() => window.__workerDraws.frames)).toBeGreaterThan(5);
  await expect.poll(() => page.evaluate(() => window.__workerDraws.batches.length)).toBe(3);
  const initial = await page.evaluate(() => window.__workerDraws);
  // Las partes de los personajes viajan juntas; no hay una llamada de dibujo por extremidad.
  expect(initial.batches).toHaveLength(3);
  expect(Math.max(...initial.batches)).toBeGreaterThan(24 * 6);
  await expect.poll(() => page.evaluate(() => window.__workerDraws.frames), { timeout: 20000 }).toBeGreaterThan(35);
  await page.locator('.fsn').screenshot({ path: 'test-results/unix-workers-three.png' });

  await page.evaluate(() => window.__mockIpc.setSwarm(30));
  await expect(page.locator('.fsn canvas')).toHaveAttribute('data-agents', '24');
  await expect(page.locator('.fsn canvas')).toHaveAttribute('data-agents-more', '6');
  await expect.poll(() => page.evaluate(() => window.__workerDraws.frames)).toBeGreaterThan(initial.frames + 5);
  expect((await page.evaluate(() => window.__workerDraws)).batches).toEqual(initial.batches);
  await page.waitForTimeout(2000);
  await page.locator('.fsn').screenshot({ path: 'test-results/unix-workers.png' });

  await page.evaluate(() => window.__mockIpc.setSwarm(0));
  await expect(page.locator('.fsn canvas')).toHaveAttribute('data-agents', '0');
  // Tras la salida, el renderer deja de enviar todos los lotes de personajes.
  await expect.poll(() => page.evaluate(() => window.__workerDraws.batches.length), { timeout: 20000 }).toBe(0);
  expect(errors).toEqual([]);
});
