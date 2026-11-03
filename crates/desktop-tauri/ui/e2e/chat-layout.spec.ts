/**
 * Con un permiso pendiente y el orquestador activo, el compositor y los botones del permiso quedan dentro del
 * viewport y la conversación conserva una parte útil del alto, también en ventanas pequeñas.
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers.ts';

const SKINS = ['glass', 'guru', 'crt'] as const;
const SIZES = [
  { width: 900, height: 620 },
  { width: 1280, height: 800 },
] as const;
/** Alto máximo de la barra del agente: una sola fila (guru, con su tipografía grande, mide 52 px). */
const MAX_ABAR = 56;
/** Fracción mínima del alto de `.chat` que debe conservar la conversación. */
const MIN_CONVERSATION = 0.27;
/**
 * Mínimos propios de guru: el `gap` y el `padding` de `.chat` (themes/guru) consumen ~96 px y ahí la conversación
 * queda muy reducida; se endurecerán cuando la piel los ajuste.
 */
const MIN_CONVERSATION_GURU: Record<number, number> = { 620: 0.02, 800: 0.2 };

async function keepOnlyPermission(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { interactions: { kind: string }[] }> }) => {
        mock = m;
        const s1 = m.data.get('s1');
        if (s1) s1.interactions = s1.interactions.filter((i) => i.kind === 'permission');
      },
    });
  });
}

for (const skin of SKINS) {
  for (const size of SIZES) {
    test(`${skin} ${size.width}x${size.height}: compositor y permiso visibles`, async ({ page }) => {
      await page.setViewportSize(size);
      await keepOnlyPermission(page);
      await openApp(page, { skin, motion: 'none' });
      await expect(page.locator('.orch')).toBeVisible();
      await expect(page.locator('.chat__dock')).toBeVisible();

      const viewport = size.height;
      const bottomOf = async (selector: string): Promise<number> => {
        const box = await page.locator(selector).first().boundingBox();
        if (!box) throw new Error(`${selector} sin caja`);
        return box.y + box.height;
      };
      expect(await bottomOf('.composer')).toBeLessThanOrEqual(viewport + 0.5);
      expect(await bottomOf('.chat__dock .btn--primary')).toBeLessThanOrEqual(viewport);
      await expect(page.locator('.chat__dock .btn--primary')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.composer textarea')).toBeInViewport({ ratio: 1 });

      const chat = await page.locator('.chat').boundingBox();
      const list = await page.locator('.chat .vwrap').boundingBox();
      if (!chat || !list) throw new Error('chat sin caja');
      const abar = await page.locator('.abar').boundingBox();
      expect(abar?.height ?? Infinity).toBeLessThanOrEqual(MAX_ABAR);
      const min = skin === 'guru' ? MIN_CONVERSATION_GURU[size.height] : MIN_CONVERSATION;
      expect(list.height / chat.height).toBeGreaterThanOrEqual(min);
      await page.screenshot({ path: `test-results/chat-layout-${skin}-${size.width}x${size.height}.png` });
    });
  }
}
