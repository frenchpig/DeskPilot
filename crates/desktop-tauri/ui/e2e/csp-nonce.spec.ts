/**
 * Regresión: Tauri añade `'nonce-…'` a `style-src` solo si index.html trae un `<style>` en línea (tauri-utils
 * `inject_nonce_token`), y con nonce el navegador ignora `'unsafe-inline'`: se bloqueaban todos los `<style>` que crea
 * `themes/index.ts` (pieles sin estilos, mascotas negras, sin tipografías). Aquí se sirve `dist/` con la CSP de
 * tauri.conf.json y, igual que Tauri, se añade el nonce únicamente si el HTML tiene un `<style>`; se comprueba que las
 * hojas de piel se aplican, las fuentes cargan y la consola no avisa de CSP. Con el `<style>` de antes, falla.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp } from './helpers.ts';

const SKINS = ['unix', 'golpe', 'aero'] as const;
const NONCE = 'nonce-4242';
const conf = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../src-tauri/tauri.conf.json'), 'utf8')) as {
  app: { security: { csp: string } };
};
const STYLE_SRC = "style-src 'self' 'unsafe-inline'";
if (!conf.app.security.csp.includes(STYLE_SRC)) throw new Error(`tauri.conf.json ya no declara «${STYLE_SRC}»: ajusta esta prueba`);
const CSP_WITH_NONCE = conf.app.security.csp.replace(STYLE_SRC, `${STYLE_SRC} '${NONCE}'`);

/**
 * Sirve index.html con la CSP de producción y, si el HTML trae un `<style>` en línea, el nonce que Tauri inyectaría.
 *
 * @param page página de Playwright, antes de navegar.
 */
async function serveWithTauriCsp(page: Page): Promise<void> {
  await page.route(/\/(index\.html)?(\?.*)?$/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    const body = await response.text();
    const inlineStyle = /<style[\s>]/i.test(body);
    await route.fulfill({
      response,
      body: inlineStyle ? body.replace(/<style(?=[\s>])/gi, `<style nonce="${NONCE.slice(6)}"`) : body,
      headers: { ...response.headers(), 'content-security-policy': inlineStyle ? CSP_WITH_NONCE : conf.app.security.csp },
    });
  });
}

for (const skin of SKINS) {
  test(`con la CSP de Tauri la piel ${skin} aplica sus estilos y tipografías`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (m) => {
      if ((m.type() === 'error' || m.type() === 'warning') && /Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
    });
    page.on('pageerror', (e) => problems.push(e.message));
    await serveWithTauriCsp(page);
    await openApp(page, { skin });
    await expect(page.locator('html')).toHaveAttribute('data-skin', skin);
    await expect(page.locator(`style[data-skin-style="${skin}"]`).first()).toBeAttached();

    const sheets = await page.evaluate((id) => {
      const nodes = [...document.querySelectorAll<HTMLStyleElement>(`style[data-skin-style="${id}"]`)];
      return nodes.map((n) => (n.sheet ? n.sheet.cssRules.length : -1));
    }, skin);
    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets.every((rules) => rules > 0), `hojas sin aplicar: ${sheets.join(',')}`).toBe(true);

    await expect.poll(() => page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length)).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
}

test('toda hoja empaquetada abre con la declaración del orden de capas', async ({ page }) => {
  await openApp(page, { skin: 'crt' });
  const heads = await page.evaluate(() =>
    [...document.styleSheets]
      .filter((s) => s.href)
      .map((s) => {
        const first = s.cssRules[0];
        return first instanceof CSSLayerStatementRule ? first.nameList.join(',') : `sin declaración: ${s.href}`;
      }),
  );
  expect(heads.length).toBeGreaterThan(0);
  for (const head of heads) expect(head).toBe('reset,tokens,base,components,skin,effects');
});
