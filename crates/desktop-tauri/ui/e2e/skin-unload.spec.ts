/**
 * En memoria solo vive la piel activa: tras cambiar de piel no quedan en el DOM los estilos, las tipografías ni los
 * efectos de la anterior (`unloadSkin` + `dispose`/limpieza de efectos), y volver a una piel descargada la restaura.
 */
import { expect, test, type Page } from '@playwright/test';
import { skinsOfFamily } from './helpers.ts';

/** Pieles que tienen sus estilos inyectados ahora (`<style data-skin-style="id">`). */
const loadedSkins = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...new Set([...document.querySelectorAll('style[data-skin-style]')].map((s) => s.getAttribute('data-skin-style') ?? ''))].sort());

/** Familias tipográficas declaradas por `@font-face` en este momento. */
const fontFamilies = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...new Set([...document.fonts].map((f) => f.family.replace(/["']/g, '')))].sort());

async function pick(page: Page, name: string, id: string): Promise<void> {
  await page.getByText(name, { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', id);
  await page.waitForTimeout(300);
}

test.describe('descarga de la piel anterior', () => {
  test('al cambiar de piel no quedan estilos, tipografías ni efectos de la anterior', async ({ page }) => {
    await page.goto(`/?${new URLSearchParams({ stream: 'off', motion: 'full', skin: 'glass' })}`);
    await page.waitForSelector('html[data-ready="true"]');
    expect(await loadedSkins(page)).toEqual(['glass']);
    await expect(page.locator('.fx-glass-noise')).toHaveCount(1);
    expect(await fontFamilies(page)).toContain('Plus Jakarta Sans Variable');

    await page.keyboard.press('Alt+t');
    await expect(page.getByRole('heading', { name: 'Apariencia', level: 2 })).toBeVisible();

    await pick(page, 'Golpe de Teatro', 'golpe');
    expect(await loadedSkins(page)).toEqual(['golpe']);
    await expect(page.locator('.fx-glass-noise')).toHaveCount(0);
    expect(await fontFamilies(page)).not.toContain('Plus Jakarta Sans Variable');
    expect(await fontFamilies(page)).toContain('Anton');
    expect(await page.evaluate(() => document.querySelectorAll('style[data-skin-style="glass"]').length)).toBe(0);

    await pick(page, 'Neo Wiwo', 'glass');
    expect(await loadedSkins(page)).toEqual(['glass']);
    await expect(page.locator('.fx-glass-noise')).toHaveCount(1);
    expect(await fontFamilies(page)).not.toContain('Anton');
    expect(await fontFamilies(page)).toContain('Plus Jakarta Sans Variable');
  });

  test('el CSS de las mascotas va con la piel: ninguna deja hojas sueltas que no se puedan quitar', async ({ page }) => {
    /** Hojas que no son de ninguna piel (`<link>` o `<style>` sin `data-skin-style`): no desaparecen con `unloadSkin`. */
    const looseSheets = (): Promise<string[]> =>
      page.evaluate(() =>
        [...document.querySelectorAll('link[rel="stylesheet"], style:not([data-skin-style])')]
          .map((n) => (n instanceof HTMLLinkElement ? (n.getAttribute('href') ?? '') : `style:${n.textContent?.length ?? 0}`))
          .sort(),
      );
    const open = async (skin: string): Promise<void> => {
      await page.goto(`/?${new URLSearchParams({ stream: 'off', motion: 'none', skin })}`);
      await page.waitForSelector('html[data-ready="true"]');
      await expect(page.locator(`style[data-skin-style="${skin}"]`).first()).toBeAttached();
      await page.waitForTimeout(300);
    };

    for (const skin of skinsOfFamily('alma')) {
      await open(skin);
      // Vite nombra el CSS de un componente importado como el componente: `Mascot-<hash>.css` sería una hoja suelta.
      const loose = (await looseSheets()).filter((href) => /mascot/i.test(href));
      expect(loose, `${skin}: hojas de mascota sueltas (¿import './mascot.css'?)`).toEqual([]);
      expect(await loadedSkins(page), skin).toEqual([skin]);
    }
  });

  test('la galería no carga los estilos de las pieles que no están activas', async ({ page }) => {
    await page.goto(`/?${new URLSearchParams({ stream: 'off', skin: 'crt' })}`);
    await page.waitForSelector('html[data-ready="true"]');
    await page.keyboard.press('Alt+t');
    await expect(page.getByRole('heading', { name: 'Apariencia', level: 2 })).toBeVisible();
    await expect(page.getByText('Golpe de Teatro', { exact: true })).toBeVisible();
    expect(await loadedSkins(page)).toEqual(['crt']);
  });
});
