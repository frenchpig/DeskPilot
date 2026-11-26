/**
 * Pasada transversal del escritorio: efecto de ventana nativo, estados de la mascota, rótulo por vista, botones
 * deshabilitados, navegación completa por teclado y escalas del sistema (100/150/200 %) en las cuatro pieles.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp } from './helpers.ts';

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

const html = (page: Page) => page.locator('html');

test.describe('efecto de ventana nativo', () => {
  test('Glass marca data-window-fx solo si el núcleo aplicó Mica, y lo quita al cambiar de piel', async ({ page }) => {
    await openApp(page, { skin: 'glass', fx: 'native', motion: 'none', stream: 'off' });
    await expect(html(page)).toHaveAttribute('data-window-fx', 'native');
    await page.keyboard.press('Alt+t');
    await page.getByText('CRT naranja', { exact: true }).click();
    await expect(html(page)).toHaveAttribute('data-skin', 'crt');
    await expect(html(page)).not.toHaveAttribute('data-window-fx', 'native');
    await page.getByText('Neo Wiwo', { exact: true }).click();
    await expect(html(page)).toHaveAttribute('data-window-fx', 'native');
  });

  test('sin soporte del sistema la UI pinta su fondo: no hay data-window-fx', async ({ page }) => {
    await openApp(page, { skin: 'glass', motion: 'none', stream: 'off' });
    await expect(html(page)).not.toHaveAttribute('data-window-fx', /.+/);
  });

  test('el diálogo de Glass conserva el desenfoque tras la minificación', async ({ page }) => {
    await openApp(page, { skin: 'glass', motion: 'none', stream: 'off', lowgpu: '0' });
    await page.getByRole('button', { name: 'Proyectos' }).click();
    const dialog = page.getByRole('dialog', { name: 'Proyectos' });
    await expect(dialog).toBeVisible();
    const filter = await dialog.evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(filter).toContain('blur');
  });
});

test.describe('servicio simulado', () => {
  test('anuncia las capacidades nuevas del servicio', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none' });
    const features = await page.evaluate(async () => {
      const ipc = (window as unknown as { __mockIpc: { call(cmd: string): Promise<{ features: string[] }> } }).__mockIpc;
      return (await ipc.call('link_status')).features;
    });
    expect(features).toEqual(expect.arrayContaining(['panel_data_v2', 'panel_items_v1', 'task_blocker_v1', 'models_v1']));
  });
});

test.describe('mascota del terminal', () => {
  test('con movimiento completo la mascota de canvas corre, espera con un permiso pendiente y trabaja al resolverlo', async ({ page }) => {
    await openApp(page, { skin: 'crt', motion: 'full', stream: 'off' });
    const mascot = page.locator('.tree__foot .mascot');
    await expect(mascot).toHaveAttribute('data-state', 'waiting');
    await expect(mascot).toHaveAttribute('data-run', 'true');
    await expect(mascot.locator('canvas')).toHaveCount(1);
    const dock = page.locator('.chat__dock');
    await dock.getByRole('button', { name: /^Permitir/ }).first().click();
    await dock.getByRole('button', { name: /^Descartar/ }).click();
    await expect(mascot).toHaveAttribute('data-state', 'running');
  });

  test('sin movimiento la mascota queda congelada (data-run falso) y sigue pintando su canvas', async ({ page }) => {
    await openApp(page, { skin: 'crt', motion: 'none', stream: 'off' });
    const mascot = page.locator('.tree__foot .mascot');
    await expect(mascot).toHaveAttribute('data-run', 'false');
    const drawn = await mascot.locator('canvas').evaluate((cv: HTMLCanvasElement) => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data.some((v) => v !== 0));
    expect(drawn).toBe(true);
  });
});

test.describe('rótulo de la caja central', () => {
  for (const skin of ['crt', 'tui'] as const) {
    test(`${skin}: sigue a la vista por data-view`, async ({ page }) => {
      const label = () => page.locator('.center').evaluate((el) => getComputedStyle(el, '::before').content);
      await openApp(page, { skin, motion: 'none', stream: 'off' });
      await expect(page.locator('.center')).toHaveAttribute('data-view', 'chat');
      expect(await label()).toContain('Sesión');
      await page.keyboard.press('Alt+m');
      await expect(page.locator('.center')).toHaveAttribute('data-view', 'missions');
      expect(await label()).toContain('Misiones');
      await page.keyboard.press('F1');
      await expect(page.locator('.center')).toHaveAttribute('data-view', 'docs');
      expect(await label()).toContain('Biblioteca');
    });

    test(`${skin}: el título del árbol no repite el botón Proyectos`, async ({ page }) => {
      await openApp(page, { skin, motion: 'none', stream: 'off' });
      const title = await page.locator('.tree').evaluate((el) => getComputedStyle(el, '::before').content);
      expect(title).not.toMatch(/proyectos/i);
    });
  }
});

test.describe('botones deshabilitados', () => {
  for (const skin of SKINS) {
    test(`${skin}: se distinguen sin opacidad`, async ({ page }) => {
      await openApp(page, { skin, motion: 'none', stream: 'off' });
      const style = await page.evaluate(() => {
        const live = document.querySelector('.btn:not([disabled])') as HTMLElement;
        const b = document.createElement('button');
        b.className = 'btn';
        b.disabled = true;
        b.textContent = 'Deshabilitado';
        live.after(b);
        const s = getComputedStyle(b);
        const out = { opacity: s.opacity, borderStyle: s.borderTopStyle, color: s.color, liveColor: getComputedStyle(live).color };
        b.remove();
        return out;
      });
      expect(style.opacity).toBe('1');
      expect(style.borderStyle).toBe('dashed');
    });
  }
});

/** Describe el elemento enfocado y si su foco se ve. */
function focusInfo(page: Page): Promise<{ name: string; tag: string; visible: boolean; inView: boolean }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const r = el.getBoundingClientRect();
    // El foco se ve en el propio elemento o en el contenedor que lo recibe con :focus-within (el campo del compositor).
    const ringed = (e: Element | null): boolean => {
      if (!e) return false;
      const s = getComputedStyle(e);
      return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
    };
    const holder = el.closest(':focus-within:not(body)');
    return {
      name: (el.getAttribute('aria-label') ?? el.textContent ?? el.getAttribute('placeholder') ?? '').trim().slice(0, 40),
      tag: el.tagName.toLowerCase(),
      visible: ringed(el) || ringed(el.parentElement?.closest('.composer__box') ?? holder),
      inView: r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight,
    };
  });
}

test.describe('navegación completa por teclado', () => {
  for (const skin of SKINS) {
    test(`${skin}: Tab recorre la interfaz sin perder el foco y cada parada es visible`, async ({ page }) => {
      await openApp(page, { skin, motion: 'none', stream: 'off' });
      const seen = new Set<string>();
      // El foco arranca en la tarjeta pendiente (a mitad del documento): al final de la página el recorrido sale al
      // navegador (body) una sola vez y vuelve al principio, sin saltarse nada ni quedarse atrapado.
      let exits = 0;
      for (let i = 0; i < 70; i++) {
        await page.keyboard.press('Tab');
        const info = await focusInfo(page);
        if (info.tag === 'body') {
          expect(++exits, `parada ${i}: salida del documento`).toBeLessThanOrEqual(1);
          continue;
        }
        expect(info.inView, `parada ${i} (${info.name})`).toBe(true);
        expect(info.visible, `parada ${i} (${info.name})`).toBe(true);
        seen.add(`${info.tag}:${info.name}`);
      }
      // La navegación, el árbol, las pestañas, el compositor y el panel lateral son alcanzables.
      for (const name of ['Chat', 'Proyectos', 'Nueva sesión', 'Comandos']) {
        expect([...seen].some((s) => s.includes(name)), `alcanza «${name}»`).toBe(true);
      }
    });

    test(`${skin}: Ctrl+K abre la paleta, Esc la cierra y el foco vuelve a la página`, async ({ page }) => {
      await openApp(page, { skin, motion: 'none', stream: 'off' });
      await page.keyboard.press('Control+k');
      const input = page.getByRole('combobox').first();
      await expect(input).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(input).toBeHidden();
      await page.keyboard.press('Tab');
      expect((await focusInfo(page)).tag).not.toBe('body');
    });

    test(`${skin}: un diálogo atrapa el foco y Esc lo devuelve a su origen`, async ({ page }) => {
      await openApp(page, { skin, motion: 'none', stream: 'off' });
      const opener = page.getByRole('button', { name: 'Proyectos' });
      await opener.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Proyectos' });
      await expect(dialog).toBeVisible();
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        // Un <dialog> modal deja el resto inerte: el foco nunca cae en la página de detrás (si se sale, queda en el documento).
        const inside = await dialog.evaluate((el) => el.contains(document.activeElement) || document.activeElement === document.body);
        expect(inside, `Tab ${i}`).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }
});

/** Escalas de pantalla de Windows: CSS px y factor de píxel (el 200 % en la ventana mínima de 900 x 600). */
const SCALES = [
  { name: '100 %', viewport: { width: 1280, height: 800 }, dpr: 1 },
  { name: '150 %', viewport: { width: 1280, height: 720 }, dpr: 1.5 },
  { name: '200 %', viewport: { width: 900, height: 600 }, dpr: 2 },
] as const;

test.describe('escalas del sistema', () => {
  for (const skin of SKINS) {
    for (const scale of SCALES) {
      test(`${skin} a ${scale.name}: sin desbordes, pestañas íntegras y axe limpio`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: scale.viewport, deviceScaleFactor: scale.dpr });
        const page = await context.newPage();
        await openApp(page, { skin, motion: 'none', stream: 'off', lowgpu: '0' });
        const layout = await page.evaluate(() => {
          const over = (sel: string) => {
            const el = document.querySelector(sel) as HTMLElement | null;
            return el ? el.scrollWidth - el.clientWidth : 0;
          };
          const tabs = [...document.querySelectorAll<HTMLElement>('.tab')].map((t) => t.getBoundingClientRect().width);
          return {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            center: over('.center'),
            composer: over('.composer'),
            tree: over('.tree'),
            minTab: Math.min(...tabs),
            centerWidth: (document.querySelector('.center') as HTMLElement).getBoundingClientRect().width,
          };
        });
        expect(layout.page).toBeLessThanOrEqual(1);
        expect(layout.center).toBeLessThanOrEqual(1);
        expect(layout.composer).toBeLessThanOrEqual(1);
        expect(layout.tree).toBeLessThanOrEqual(1);
        expect(layout.minTab).toBeGreaterThanOrEqual(100);
        expect(layout.centerWidth).toBeGreaterThanOrEqual(400);
        expect(await serious(page)).toEqual([]);
        await context.close();
      });
    }
  }
});
