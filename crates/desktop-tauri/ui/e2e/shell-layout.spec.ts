/**
 * Reparto de altura del árbol lateral y de ancho de la barra de estado en ventanas pequeñas: lo esencial
 * (sesiones, conexión, agente, contexto) no se recorta en ninguna piel.
 */
import { expect, test } from '@playwright/test';
import { openApp } from './helpers.ts';

const SKINS = ['glass', 'unix', 'guru', 'turbo', 'verbos', 'consejo'] as const;
const SIZES = [
  { width: 900, height: 620 },
  { width: 1280, height: 800 },
] as const;
const MIN_ROWS = 3;

for (const skin of SKINS) {
  for (const vp of SIZES) {
    test(`shell ${skin} ${vp.width}x${vp.height}: árbol con filas y barra completa`, async ({ page }) => {
      await page.setViewportSize(vp);
      await openApp(page, { skin, motion: 'none' });
      // En ventana estrecha (< 1100 px) el árbol es un cajón: se abre para medir sus filas.
      if (vp.width < 1100) await page.getByRole('button', { name: 'Panel de sesiones' }).click();

      const visibleRows = await page.evaluate(() => {
        const box = document.querySelector('.tree__scroll')!.getBoundingClientRect();
        return [...document.querySelectorAll('.tree__scroll .sess-item')].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.height > 0 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
        }).length;
      });
      expect(visibleRows, 'filas de sesión completas a la vista').toBeGreaterThanOrEqual(MIN_ROWS);

      const clipped = await page.evaluate(() =>
        ['.sbar__link', '.sbar__grow'].flatMap((sel) => {
          const el = document.querySelector<HTMLElement>(sel)!;
          if (getComputedStyle(el).display === 'none') return [];
          return [{ sel, width: el.clientWidth, overflow: el.scrollWidth - el.clientWidth }];
        }),
      );
      expect(clipped.map((c) => c.sel)).toEqual(expect.arrayContaining(['.sbar__link', '.sbar__grow']));
      for (const c of clipped) {
        expect(c.width, `${c.sel} con ancho`).toBeGreaterThan(0);
        expect(c.overflow, `${c.sel} sin recorte`).toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: `test-results/shell-${skin}-${vp.width}x${vp.height}.png`, animations: 'disabled' });
    });
  }
}
