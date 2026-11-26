/**
 * Piel Gurú (revamp R4): capturas de las vistas principales x full/subtle/none con axe sin serious/critical, y
 * comprobaciones de las capas de efecto (marco rojo y copper fijos y aparte de `.shell`, sin bloqueo del puntero), del
 * rail con iconos de píxel, de la cabecera de una fila con el título entero y de la carga diferida de los efectos.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/guru';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { skin: 'guru', motion, stream: 'off', ...extra });
}

const SCENES: Scene[] = [
  { name: 'chat', open: (page, m) => boot(page, m, { stream: 'frozen', perm: '0' }) },
  { name: 'permiso', open: (page, m) => boot(page, m, { stream: 'frozen', perm: '1' }) },
  { name: 'pregunta', open: (page, m) => boot(page, m, { stream: 'frozen', q: '1' }) },
  { name: 'uso', open: (page, m) => boot(page, m, { view: 'usage' }) },
  {
    name: 'misiones',
    open: async (page, m) => {
      await boot(page, m);
      await page.keyboard.press('Alt+m');
      await expect(page.getByRole('table')).toBeVisible();
    },
  },
  {
    name: 'docs',
    open: async (page, m) => {
      await boot(page, m, { view: 'docs' });
      await page.getByRole('button', { name: /Arquitectura/ }).click();
      await expect(page.locator('.code__pre').first()).toHaveAttribute('data-highlighted', 'true');
    },
  },
  {
    name: 'planes',
    open: async (page, m) => {
      await boot(page, m);
      await page.keyboard.press('Alt+3');
      await installServiceStub(page, { ownPlan: OWN });
      await page.keyboard.press('F8');
      await expect(page.getByRole('region', { name: 'Visor de plan' }).getByRole('heading', { name: 'Plan de esta sesión' })).toBeVisible();
    },
  },
  {
    name: 'ajustes',
    open: async (page, m) => {
      await boot(page, m);
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await expect(page.locator('[data-field="sessions.orchestrator"]')).toBeVisible();
    },
  },
  { name: 'apariencia', open: (page, m) => boot(page, m, { view: 'appearance' }) },
  { name: 'paleta', open: (page, m) => boot(page, m, { palette: '1' }) },
  {
    name: 'dialogo',
    open: async (page, m) => {
      await boot(page, m);
      await page.keyboard.press('F2');
      await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible();
    },
  },
];

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

for (const scene of SCENES) {
  for (const motion of MOTIONS) {
    test(`guru ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('capas de efecto', () => {
  test('el marco rojo y el copper son capas fijas, apagadas y sin puntero', async ({ page }) => {
    await boot(page, 'full');
    const frame = page.locator('.fx-gu-frame');
    const copper = page.locator('.fx-gu-copper');
    await expect(frame).toHaveCount(1);
    await expect(copper).toHaveCount(1);
    await expect(copper.locator('.cb')).toHaveCount(8);
    for (const layer of [frame, copper]) {
      const info = await layer.evaluate((el) => {
        const s = getComputedStyle(el);
        return { position: s.position, pointer: s.pointerEvents, hidden: el.getAttribute('aria-hidden') };
      });
      expect(info).toEqual({ position: 'fixed', pointer: 'none', hidden: 'true' });
    }
    expect(await frame.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
    expect(await page.locator('.shell').evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  });

  test('el JS y el CSS de efectos llegan en diferido y solo con esta piel', async ({ page }) => {
    await openApp(page, { skin: 'glass', stream: 'off' });
    await expect(page.locator('.fx-gu-frame')).toHaveCount(0);
    const html = await (await page.request.get('/')).text();
    expect(html).not.toMatch(/fx-gu|guru\/effects/);
    await openApp(page, { skin: 'guru', motion: 'full' });
    await expect(page.locator('.fx-gu-frame')).toHaveCount(1);
  });

  test('las capas desaparecen al cambiar de piel', async ({ page }) => {
    await boot(page, 'full');
    await expect(page.locator('.fx-gu-copper')).toHaveCount(1);
    await openApp(page, { skin: 'glass', motion: 'full', stream: 'off' });
    await expect(page.locator('.fx-gu-copper')).toHaveCount(0);
  });
});

test.describe('estructura de la piel', () => {
  test('el rail usa iconos de píxel con etiqueta corta y el activo en naranja', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const chat = page.locator('[data-nav="chat"]');
    const info = await chat.evaluate((el) => {
      const before = getComputedStyle(el, '::before');
      const after = getComputedStyle(el, '::after');
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--ami-orange)';
      document.body.append(probe);
      const orange = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { mask: before.maskImage || before.webkitMaskImage, label: after.content, bg: getComputedStyle(el).backgroundColor, orange };
    });
    expect(info.mask).toContain('url(');
    expect(info.label.toLowerCase()).toBe('"chat"');
    expect(info.bg).toBe(info.orange);
  });

  test('la cabecera es de una fila y el título de la sesión no se corta', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const head = page.locator('.abar');
    const title = head.locator('.abar__rename').first();
    await expect(title).toBeVisible();
    const clipped = await title.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(clipped).toBe(false);
    const box = await head.boundingBox();
    expect(box?.height ?? 999).toBeLessThanOrEqual(64);
  });

  test('el System Request deja pulsar «Permitir» a 1280x720', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openApp(page, { skin: 'guru', motion: 'none', stream: 'frozen', perm: '1' });
    const allow = page.getByRole('button', { name: /Permitir/ }).first();
    await expect(allow).toBeVisible();
    await allow.click({ trial: true });
  });

  test('la mascota Boing lleva cara y publica su ánimo', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    const mascot = page.locator('.gum[data-kind="guru-boing"]').first();
    await expect(mascot).toBeVisible();
    await expect(mascot).toHaveAttribute('data-state', /running|waiting|idle|ok|error|killed/);
    await expect(mascot.locator('[data-part="eyes"]')).toHaveCount(1);
  });
});
