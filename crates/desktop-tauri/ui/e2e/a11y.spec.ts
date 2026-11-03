/** axe sin violaciones serias ni críticas (incluye contraste) en cada piel y vista. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp, skinsOfFamily } from './helpers.ts';

/** Clásicas + alma: axe es barato y estable, así que recorre todas las vistas en las 16 pieles. */
const ALL_SKINS = [...SKINS, ...skinsOfFamily('alma')];

const SCENES: [string, Record<string, string>][] = [
  ['chat con permiso', {}],
  ['chat con pregunta', { q: '1' }],
  ['chat con movimiento completo', { motion: 'full' }],
  ['uso', { view: 'usage' }],
  ['apariencia', { view: 'appearance' }],
  ['documentación', { view: 'docs' }],
  ['paleta', { palette: '1' }],
];

async function serious(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

for (const skin of ALL_SKINS) {
  for (const [name, params] of SCENES) {
    test(`axe ${skin}: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openApp(page, { skin, motion: 'none', ...params });
      expect(await serious(page)).toEqual([]);
    });
  }
}
