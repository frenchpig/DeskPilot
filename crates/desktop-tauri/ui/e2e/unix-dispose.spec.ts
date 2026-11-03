/**
 * La piel «unix» (navegador FSN 3D) no deja nada vivo al salir de ella: ni el panel, ni los `<canvas>`, ni contextos WebGL.
 * Sin GPU (CI) el panel cae a la vista plana SVG, que también debe verse y retirarse.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface TrackedContext {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext | WebGL2RenderingContext;
}

declare global {
  interface Window {
    __glContexts: TrackedContext[];
  }
}

/**
 * Registra cada contexto WebGL que se crea (o, con `block`, los rechaza como en un equipo sin GPU).
 *
 * @param page página de Playwright, antes de navegar.
 * @param block si es `true`, `getContext('webgl*')` devuelve `null`.
 */
async function trackWebgl(page: Page, block: boolean): Promise<void> {
  await page.addInitScript((blockWebgl) => {
    window.__glContexts = [];
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type.startsWith('webgl') || type === 'experimental-webgl') {
        if (blockWebgl) return null;
        const gl = (original as (t: string, ...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
        if (gl) window.__glContexts.push({ canvas: this, gl: gl as WebGLRenderingContext });
        return gl;
      }
      return (original as (t: string, ...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
    } as typeof original;
  }, block);
}

/** Contextos WebGL creados que siguen vivos (no perdidos). */
const liveContexts = (page: Page): Promise<number> => page.evaluate(() => window.__glContexts.filter((c) => !c.gl.isContextLost()).length);

/** Cambia de piel desde Apariencia. */
async function pick(page: Page, name: string, id: string): Promise<void> {
  await page.keyboard.press('Alt+t');
  await expect(page.getByRole('heading', { name: 'Apariencia', level: 2 })).toBeVisible();
  await page.getByText(name, { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', id);
  await page.waitForTimeout(400);
}

/** Abre la maqueta ya en `unix` con movimiento completo y espera al panel FSN. */
async function openUnix(page: Page): Promise<void> {
  await page.goto(`/?${new URLSearchParams({ stream: 'off', motion: 'full', skin: 'unix' })}`);
  await page.waitForSelector('html[data-ready="true"]');
  await expect(page.locator('.fsn')).toHaveCount(1);
  await page.waitForTimeout(600);
}

test.describe('piel unix: descarga del navegador FSN', () => {
  test('unix → glass → unix: sin panel, canvas ni contextos WebGL al salir', async ({ page }) => {
    await trackWebgl(page, false);
    await openUnix(page);
    const view = await page.locator('.fsn').getAttribute('data-view');
    expect(['3d', 'flat']).toContain(view);
    if (view === '3d') {
      await expect(page.locator('.fsn canvas')).toHaveCount(1);
      expect(await liveContexts(page)).toBeGreaterThan(0);
    }

    await pick(page, 'Neo Wiwo', 'glass');
    await expect(page.locator('.fsn')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await liveContexts(page)).toBe(0);

    await pick(page, 'Es un sistema Unix', 'unix');
    // Apariencia es una vista sin panel lateral: el visor reaparece al volver al chat.
    await expect(page.locator('.fsn')).toHaveCount(0);
    expect(await liveContexts(page)).toBe(0);
    await page.locator('.navbtn', { hasText: 'Chat' }).first().click();
    await expect(page.locator('.fsn')).toHaveCount(1);
    await pick(page, 'Neo Wiwo', 'glass');
    await expect(page.locator('.fsn')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await liveContexts(page)).toBe(0);
  });

  test('sin WebGL el visor es el plano SVG y se retira con la piel', async ({ page }) => {
    await trackWebgl(page, true);
    await openUnix(page);
    await expect(page.locator('.fsn')).toHaveAttribute('data-view', 'flat');
    await expect(page.locator('.fsn svg.fsn__flat')).toBeVisible();
    await expect(page.locator('.fsn canvas')).toHaveCount(0);

    await pick(page, 'Neo Wiwo', 'glass');
    await expect(page.locator('.fsn')).toHaveCount(0);
  });

  test('con movimiento apagado el visor es plano aunque haya WebGL', async ({ page }) => {
    await trackWebgl(page, false);
    await page.goto(`/?${new URLSearchParams({ stream: 'off', motion: 'none', skin: 'unix' })}`);
    await page.waitForSelector('html[data-ready="true"]');
    await expect(page.locator('.fsn')).toHaveAttribute('data-view', 'flat');
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(await liveContexts(page)).toBe(0);
  });
});

const SETTLE_MS = 5000;
const tauriCsp = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../src-tauri/tauri.conf.json'), 'utf8')) as {
  app: { security: { csp: string } };
}).app.security.csp;

/**
 * Sirve la app con la CSP de producción, o con un `style-src` que bloquea todo `<style>` (el efecto de un nonce que anula
 * `'unsafe-inline'`), para comprobar que el visor no depende de que su CSS cargue.
 *
 * @param page página de Playwright, antes de navegar.
 * @param blockStyles si es `true`, `style-src` queda en `'self' 'nonce-4242'`.
 */
async function serveWithCsp(page: Page, blockStyles: boolean): Promise<void> {
  const csp = blockStyles ? tauriCsp.replace("style-src 'self' 'unsafe-inline'", "style-src 'self' 'nonce-4242'") : tauriCsp;
  await page.route(/\/(index\.html)?(\?.*)?$/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
}

for (const blockStyles of [false, true]) {
  test.describe(`piel unix: el panel lateral no crece (${blockStyles ? 'hojas de estilo bloqueadas' : 'CSS normal'})`, () => {
    test('scrollHeight de aside.side estable 5 s y un solo visor y canvas', async ({ page }) => {
      await serveWithCsp(page, blockStyles);
      await trackWebgl(page, false);
      await openUnix(page);
      const side = page.locator('aside.side');
      const measure = (): Promise<{ scroll: number; client: number }> => side.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
      const first = await measure();
      await page.waitForTimeout(SETTLE_MS);
      const last = await measure();
      expect(last.scroll, 'el scroll del panel creció').toBeLessThanOrEqual(first.scroll + 2);
      expect(last.scroll).toBeLessThan(4000);
      await expect(page.locator('.fsn')).toHaveCount(1);
      expect(await page.locator('.fsn canvas').count()).toBeLessThanOrEqual(1);
      const view = await page.locator('.fsn__view').evaluate((el) => el.getBoundingClientRect().height);
      expect(view).toBeLessThanOrEqual(310);
    });
  });
}
