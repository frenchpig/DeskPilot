/**
 * Presupuesto de alto de la conversación (línea base, F0): fracción del alto de `.chat` (sin la barra del agente) que
 * ocupa `.vlist`, con y sin subagentes y con y sin tarjeta de permiso, en 1280×800 y 1280×720. Solo registra los
 * ratios: aún no falla por umbral (lo fijarán F3-F5 tras reorganizar el compositor y el orquestador).
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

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

for (const size of SIZES) {
  for (const swarm of SWARMS) {
    for (const perm of PERMS) {
      test(`línea base ${size.width}x${size.height} swarm=${swarm} perm=${perm}`, async ({ page }, info) => {
        await page.setViewportSize(size);
        await openApp(page, { skin: 'glass', motion: 'none', swarm: String(swarm), perm: String(perm) });
        await expect(page.locator('.vlist')).toBeVisible();
        expect(await page.locator('.chat__dock').count()).toBe(perm);
        const b = await measure(page);
        const line = `[layout-budget] ${size.width}x${size.height} swarm=${swarm} perm=${perm}: vlist=${b.vlist.toFixed(0)} chat=${b.chat.toFixed(0)} abar=${b.abar.toFixed(0)} ratio=${b.ratio.toFixed(3)}`;
        console.log(line);
        info.annotations.push({ type: 'ratio', description: line });
        expect(b.vlist).toBeGreaterThan(0);
        expect(b.ratio).toBeGreaterThan(0);
        expect(b.ratio).toBeLessThanOrEqual(1);
      });
    }
  }
}
