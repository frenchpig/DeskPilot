/**
 * Presupuesto de alto de la conversación (F4): fracción del alto de `.chat` (sin la barra del agente) que ocupa
 * `.vlist`, con y sin subagentes y con y sin tarjeta de permiso, en 1280×800 y 1280×720. Debe ser al menos
 * `MIN_RATIO` en todas las combinaciones (decisión 5: también con permiso a 1280×720, con la tarjeta haciendo scroll
 * interno), y con permiso el comando se ve sin hacer scroll en la tarjeta.
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

/** Fracción mínima del alto útil del chat que conserva la conversación. */
const MIN_RATIO = 0.6;
const SIZES = [
  { width: 1280, height: 800 },
  { width: 1280, height: 720 },
] as const;
const SWARMS = [0, 30] as const;
const PERMS = [0, 1] as const;

/** Medidas de una combinación: alto útil de la conversación frente al de `.chat` sin `.abar`. */
interface Budget {
  vlist: number;
  chat: number;
  abar: number;
  ratio: number;
}

/**
 * Mide la conversación de la sesión visible.
 *
 * @param page página con la maqueta lista.
 * @returns alto de `.vlist`, de `.chat`, de `.abar` y el cociente `vlist / (chat − abar)`.
 */
async function measure(page: Page): Promise<Budget> {
  return page.evaluate(() => {
    const h = (sel: string): number => document.querySelector<HTMLElement>(sel)?.getBoundingClientRect().height ?? 0;
    const vlist = h('.vlist');
    const chat = h('.chat');
    const abar = h('.abar');
    return { vlist, chat, abar, ratio: chat > abar ? vlist / (chat - abar) : 0 };
  });
}

/**
 * Comprueba que el comando del permiso está entero a la vista con la tarjeta sin desplazar, por encima de sus
 * acciones fijas.
 *
 * @param page página con la tarjeta de permiso abierta.
 */
async function expectCommandVisible(page: Page): Promise<void> {
  const cmd = page.locator('.chat__dock .card__cmd');
  await expect(cmd).toBeInViewport({ ratio: 1 });
  const box = await cmd.boundingBox();
  const actions = await page.locator('.chat__dock .card__actions').boundingBox();
  if (!box || !actions) throw new Error('la tarjeta de permiso no tiene comando o acciones');
  expect(box.y + box.height).toBeLessThanOrEqual(actions.y + 0.5);
}

for (const size of SIZES) {
  for (const swarm of SWARMS) {
    for (const perm of PERMS) {
      test(`presupuesto ${size.width}x${size.height} swarm=${swarm} perm=${perm}`,async ({ page }, info) => {
        await page.setViewportSize(size);
        await openApp(page, { skin: 'glass', motion: 'none', swarm: String(swarm), perm: String(perm) });
        await expect(page.locator('.vlist')).toBeVisible();
        expect(await page.locator('.chat__dock').count()).toBe(perm);
        const b = await measure(page);
        const line = `[layout-budget] ${size.width}x${size.height} swarm=${swarm} perm=${perm}: vlist=${b.vlist.toFixed(0)} chat=${b.chat.toFixed(0)} abar=${b.abar.toFixed(0)} ratio=${b.ratio.toFixed(3)}`;
        console.log(line);
        info.annotations.push({ type: 'ratio', description: line });
        expect(b.vlist).toBeGreaterThan(0);
        expect(b.ratio).toBeGreaterThanOrEqual(MIN_RATIO);
        expect(b.ratio).toBeLessThanOrEqual(1);
        if (perm === 1) await expectCommandVisible(page);
      });
    }
  }
}
