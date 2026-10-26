import type { Page } from '@playwright/test';

export const SKINS = ['crt', 'tui', 'glass', 'aero'] as const;
export const MOTIONS = ['full', 'subtle', 'none'] as const;
export const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

export type Skin = (typeof SKINS)[number];
export type Motion = (typeof MOTIONS)[number];

/**
 * Abre la maqueta con parámetros deterministas y espera a que esté lista y estable.
 *
 * @param page página de Playwright.
 * @param params parámetros de URL (`skin`, `motion`, `stream`, `view`, `q`, `palette`, `history`).
 */
export async function openApp(page: Page, params: Record<string, string> = {}): Promise<void> {
  const query = new URLSearchParams({ stream: 'frozen', ...params });
  await page.goto(`/?${query}`);
  await page.waitForSelector('html[data-ready="true"]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450);
}
