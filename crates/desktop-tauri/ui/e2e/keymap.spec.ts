/** Keymap completo contra el servidor simulado: cada atajo por defecto, Alt+1..9 y las teclas que se queda WebView2. */
import { expect, test } from '@playwright/test';
import { openApp } from './helpers.ts';

/** Atajos por defecto (`src/config.rs`, `KeysCfg::default`). */
const DEFAULTS: Record<string, string> = {
  new_session: 'f2', close_tab: 'ctrl+w', next_tab: 'f6', prev_tab: 'f5', next_project: 'shift+f6', prev_project: 'shift+f5',
  toggle_tree: 'alt+p', chat_mode: 'f3', theme: 'alt+t', quit: 'f10', interrupt: 'ctrl+c', perm_allow: 'alt+y', perm_deny: 'alt+d',
  perm_mode: 'shift+tab', restart: 'f4', model: 'f7', plans: 'f8', docs: 'f1', swarm: 'f12', worktrees: 'alt+w', paste_image: 'alt+v',
  copy_last: 'alt+c', search: 'ctrl+f', select_mode: 'f9', chat_up: 'pageup', chat_down: 'pagedown', panel_up: 'alt+pageup',
  panel_down: 'alt+pagedown', settings: 'alt+s', team_menu: 'shift+f2', missions: 'alt+m', team_send: 'ctrl+shift+enter',
  rename_session: 'ctrl+r',
};

/** Traduce `ctrl+shift+enter` al formato de Playwright (`Control+Shift+Enter`). */
function playwrightKey(spec: string): string {
  const names: Record<string, string> = { ctrl: 'Control', alt: 'Alt', shift: 'Shift', pageup: 'PageUp', pagedown: 'PageDown', enter: 'Enter', tab: 'Tab' };
  return spec.split('+').map((p) => names[p] ?? (/^f\d+$/.test(p) ? p.toUpperCase() : p)).join('+');
}

const lastCmd = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.dataset.lastCmd ?? '');

test.beforeEach(async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
  await page.evaluate(() => { (window as unknown as { __alive: boolean }).__alive = true; });
});

test('los 33 atajos por defecto ejecutan su comando y la página sigue viva', async ({ page }) => {
  expect(Object.keys(DEFAULTS)).toHaveLength(33);
  for (const [cmd, spec] of Object.entries(DEFAULTS)) {
    await page.evaluate(() => { delete document.documentElement.dataset.lastCmd; });
    await page.keyboard.press(playwrightKey(spec));
    expect(await lastCmd(page), `${cmd} (${spec})`).toBe(cmd);
    await expect(page.locator('#app')).toBeAttached();
    // Algunos atajos abren un diálogo modal (nueva sesión, cerrar, renombrar, swarm, worktrees); varios lo hacen tras
    // leer datos, así que se espera un instante antes de cerrarlo para probar el siguiente.
    await page.waitForTimeout(120);
    if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  }
  expect(await page.evaluate(() => (window as unknown as { __alive?: boolean }).__alive)).toBe(true);
});

test('Alt+1..9 va a la pestaña correspondiente', async ({ page }) => {
  const tabs = await page.locator('.tab').count();
  for (let n = 1; n <= Math.min(tabs, 3); n++) {
    await page.keyboard.press(`Alt+${n}`);
    expect(await lastCmd(page)).toBe(`goto_tab_${n}`);
    await expect(page.locator('.tab').nth(n - 1).locator('.tab__main')).toHaveAttribute('aria-current', 'true');
  }
  await page.keyboard.press('Alt+9');
  expect(await lastCmd(page)).toBe('goto_tab_9');
});

test('las teclas del navegador se cancelan: F1, F5, F7, F12, Ctrl+F, Ctrl+R y Ctrl+W', async ({ page }) => {
  const results = await page.evaluate(() => {
    const send = (key: string, code: string, extra: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent('keydown', { key, code, cancelable: true, bubbles: true, ...extra });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return {
      f1: send('F1', 'F1'), f5: send('F5', 'F5'), f7: send('F7', 'F7'), f12: send('F12', 'F12'),
      ctrlF: send('f', 'KeyF', { ctrlKey: true }), ctrlR: send('r', 'KeyR', { ctrlKey: true }), ctrlW: send('w', 'KeyW', { ctrlKey: true }),
      typing: send('a', 'KeyA'),
    };
  });
  expect(results).toEqual({ f1: true, f5: true, f7: true, f12: true, ctrlF: true, ctrlR: true, ctrlW: true, typing: false });
});

test('con la paleta abierta los atajos no ejecutan comandos pero Esc la cierra', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => { delete document.documentElement.dataset.lastCmd; });
  await page.keyboard.press('F2');
  expect(await lastCmd(page)).toBe('');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('la paleta muestra el atajo configurado de cada comando', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.keyboard.type('pestaña siguiente');
  await expect(page.locator('.cmd').first().locator('.kbd')).toHaveText('F6');
  await page.keyboard.press('Enter');
  expect(await lastCmd(page)).toBe('tab.next');
});

test('con un diálogo abierto los atajos no actúan debajo, pero las teclas del navegador siguen canceladas', async ({ page }) => {
  await page.keyboard.press('F2');
  await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
  await page.evaluate(() => { delete document.documentElement.dataset.lastCmd; });
  await page.keyboard.press('Control+c');
  await page.keyboard.press('F6');
  expect(await lastCmd(page)).toBe('');
  const prevented = await page.evaluate(() => {
    const e = new KeyboardEvent('keydown', { key: 'F5', code: 'F5', cancelable: true, bubbles: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});
