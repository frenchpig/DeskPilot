/**
 * Piel «unix»: los subagentes de la sesión visible aparecen en el paisaje FSN (WebGL) o, sin él, en el plano SVG.
 * El número y el estado de los bloques salen de `?swarm=N` del servidor simulado o de `__mockIpc.setSwarm(n)` en caliente.
 *
 * Con `UNIX3D_SHOTS=<carpeta>` además deja una captura del visor por caso (no es parte de la verificación).
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.UNIX3D_SHOTS;
/** Casillas individuales del paisaje (`MAX_AGENTS` en src/themes/unix/swarm.ts). */
const CAP = 24;

declare global {
  interface Window {
    __mockIpc: { setSwarm(n: number): void };
  }
}

/**
 * Quita las interacciones pendientes de la sesión principal para que el ánimo sea `running` y no `waiting`.
 *
 * @param page página, antes de navegar.
 */
async function withoutPending(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let mock: unknown;
    Object.defineProperty(window, '__mockIpc', {
      configurable: true,
      get: () => mock,
      set: (m: { data: Map<string, { interactions: unknown[] }> }) => {
        mock = m;
        const s1 = m.data.get('s1');
        if (s1) s1.interactions = [];
      },
    });
  });
}

/**
 * Abre la maqueta en `unix` con `n` subagentes y espera al visor.
 *
 * @param page página.
 * @param n subagentes simulados.
 * @param motion `full` (3D si hay WebGL) o `none` (plano estático).
 */
async function open(page: Page, n: number, motion: 'full' | 'none'): Promise<void> {
  await page.goto(`/?${new URLSearchParams({ stream: 'off', motion, skin: 'unix', swarm: String(n) })}`);
  await page.waitForSelector('html[data-ready="true"]');
  await expect(page.locator('.fsn')).toHaveCount(1);
  await expect(page.locator('.fsn__view')).toHaveAttribute('data-agents', String(Math.min(n, CAP)));
}

/** Sube el número de bloques que ve el visor (canvas en 3D, SVG en plano). */
async function blocks(page: Page): Promise<number> {
  const view = await page.locator('.fsn').getAttribute('data-view');
  if (view === '3d') return Number(await page.locator('.fsn canvas').getAttribute('data-agents'));
  return page.locator('.fsn .fl-agent:not([data-state="more"])').count();
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.waitForTimeout(6000);
  await page.locator('.fsn').screenshot({ path: `${SHOTS}/${name}.png` });
}

test.describe('piel unix: subagentes en el paisaje', () => {
  for (const n of [0, 3, 12]) {
    test(`con ${n} subagentes el visor dibuja ${n} bloques`, async ({ page }) => {
      await withoutPending(page);
      await open(page, n, 'full');
      await expect.poll(() => blocks(page)).toBe(n);
      expect(await page.locator('.fsn__view').getAttribute('data-agents-more')).toBe('0');
      const height = await page.locator('.fsn__view').evaluate((el) => el.getBoundingClientRect().height);
      expect(height).toBeLessThanOrEqual(310);
      await shot(page, `swarm-${n}`);
    });
  }

  test('en caliente: suben, se cuentan, se agrupan en «+N» y se hunden', async ({ page }) => {
    await withoutPending(page);
    await open(page, 0, 'full');
    const side = page.locator('aside.side');
    const scroll = (): Promise<number> => side.evaluate((el) => el.scrollHeight);
    const before = await scroll();
    for (const [n, shown, more] of [[5, 5, 0], [30, CAP, 6], [2, 2, 0], [0, 0, 0]] as const) {
      await page.evaluate((count) => window.__mockIpc.setSwarm(count), n);
      await expect(page.locator('.fsn__view')).toHaveAttribute('data-agents', String(shown));
      await expect(page.locator('.fsn__view')).toHaveAttribute('data-agents-more', String(more));
      await expect.poll(() => blocks(page)).toBe(shown);
      if (n === 30) await shot(page, 'swarm-30-aggregate');
    }
    expect(await scroll(), 'el panel lateral creció').toBeLessThanOrEqual(before + 2);
    await expect(page.locator('.fsn')).toHaveCount(1);
    expect(await page.locator('.fsn canvas').count()).toBeLessThanOrEqual(1);
  });

  test('en 3D la etiqueta del subagente más reciente se ve sin tocar nada', async ({ page }) => {
    await withoutPending(page);
    await open(page, 12, 'full');
    test.skip((await page.locator('.fsn').getAttribute('data-view')) !== '3d', 'sin WebGL el visor es el plano');
    await page.locator('.fsn').scrollIntoViewIfNeeded();
    const tag = page.locator('.fsn__tag--agent');
    await expect(tag).toBeVisible();
    await expect(tag).toContainText('Plan · medir latencia 12');
    await expect(tag).toHaveAttribute('data-state', 'working');
  });
});

test.describe('piel unix: plano de reserva con subagentes', () => {
  test('con movimiento apagado cada estado tiene su bloque y su nombre', async ({ page }) => {
    await withoutPending(page);
    await open(page, 12, 'none');
    await expect(page.locator('.fsn')).toHaveAttribute('data-view', 'flat');
    await expect(page.locator('canvas')).toHaveCount(0);
    const count = (state: string): Promise<number> => page.locator(`.fl-agent[data-state="${state}"]`).count();
    expect([await count('working'), await count('done'), await count('failed'), await count('waiting')]).toEqual([8, 2, 2, 0]);
    await expect(page.locator('.fl-agent title').first()).toContainText('Explore · buscar usos 1');
    await shot(page, 'swarm-12-flat');
  });

  test('con un permiso pendiente los que trabajan esperan (ámbar)', async ({ page }) => {
    await open(page, 3, 'none');
    await expect(page.locator('.fl-agent[data-state="waiting"]')).toHaveCount(2);
    await expect(page.locator('.fl-agent[data-state="working"]')).toHaveCount(0);
  });

  test('pasadas 24 se agrupan en un único bloque «+N»', async ({ page }) => {
    await withoutPending(page);
    await open(page, 40, 'none');
    await expect(page.locator('.fl-agent:not([data-state="more"])')).toHaveCount(CAP);
    await expect(page.locator('.fl-agent[data-state="more"]')).toHaveCount(1);
    await expect(page.locator('.fl-agent[data-state="more"] text')).toHaveText('+16');
  });

  test('sin WebGL (con movimiento) también se ven los subagentes', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type.startsWith('webgl') || type === 'experimental-webgl') return null;
        return (original as (t: string, ...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
      } as typeof original;
    });
    await withoutPending(page);
    await open(page, 3, 'full');
    await expect(page.locator('.fsn')).toHaveAttribute('data-view', 'flat');
    await expect(page.locator('.fl-agent')).toHaveCount(3);
  });
});
