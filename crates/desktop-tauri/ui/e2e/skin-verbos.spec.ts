/**
 * Piel Verbos (revamp R4): capturas de las vistas principales x full/subtle/none con axe sin serious/critical, y
 * comprobaciones de las capas de efecto (escena pintada fija y sin puntero, fuera de `.shell`), del rail con iconos de
 * píxel, de la barra de título magenta del panel con foco, de la cabecera con el título entero y de la carga diferida.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOTIONS, openApp, type Motion } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/verbos';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, motion: Motion): Promise<void>;
}

async function boot(page: Page, motion: Motion, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { skin: 'verbos', motion, stream: 'off', ...extra });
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

/** Violaciones axe serias o críticas de la página abierta, con su resumen de fallo. */
async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

for (const scene of SCENES) {
  for (const motion of MOTIONS) {
    test(`verbos ${scene.name} ${motion}: captura y axe`, async ({ page }) => {
      await scene.open(page, motion);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${scene.name}-${motion}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}

test.describe('capas de efecto', () => {
  test('la escena pintada es una capa fija, sin puntero y fuera de .shell', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen', perm: '0' });
    const scene = page.locator('.fx-vb-scene');
    await expect(scene).toHaveCount(1);
    await expect(scene.locator('canvas')).toHaveCount(1);
    const info = await scene.evaluate((el) => {
      const s = getComputedStyle(el);
      return { position: s.position, pointer: s.pointerEvents, hidden: el.getAttribute('aria-hidden'), inShell: !!el.closest('.shell') };
    });
    expect(info).toEqual({ position: 'fixed', pointer: 'none', hidden: 'true', inShell: false });
    await expect(scene).toHaveCSS('visibility', 'visible');
    expect(await page.locator('.shell').evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  });

  test('la escena se oculta fuera de la vista de chat', async ({ page }) => {
    await boot(page, 'full', { view: 'usage' });
    await expect(page.locator('.fx-vb-scene')).toHaveCSS('visibility', 'hidden');
  });

  test('el JS y el CSS de efectos llegan en diferido y solo con esta piel', async ({ page }) => {
    await openApp(page, { skin: 'glass', stream: 'off' });
    await expect(page.locator('.fx-vb-scene')).toHaveCount(0);
    const html = await (await page.request.get('/')).text();
    expect(html).not.toMatch(/fx-vb|verbos\/effects/);
    await openApp(page, { skin: 'verbos', motion: 'full' });
    await expect(page.locator('.fx-vb-scene')).toHaveCount(1);
  });

  test('las capas desaparecen al cambiar de piel', async ({ page }) => {
    await boot(page, 'full');
    await expect(page.locator('.fx-vb-scene')).toHaveCount(1);
    await openApp(page, { skin: 'glass', motion: 'full', stream: 'off' });
    await expect(page.locator('.fx-vb-scene')).toHaveCount(0);
  });
});

test.describe('estructura de la piel', () => {
  test('el rail usa iconos de píxel y la vista activa va en magenta', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const chat = page.locator('.rail__btn[data-nav="chat"]');
    const info = await chat.evaluate((el) => {
      const before = getComputedStyle(el, '::before');
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--v-magenta)';
      document.body.append(probe);
      const magenta = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { mask: before.maskImage || before.webkitMaskImage, bg: getComputedStyle(el).backgroundColor, magenta, svg: getComputedStyle(el.querySelector('svg')!).display };
    });
    expect(info.mask).toContain('url(');
    expect(info.svg).toBe('none');
    expect(info.bg).toBe(info.magenta);
  });

  test('el panel central lleva su título en una barra magenta', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen' });
    const bar = await page.locator('[data-region="center"]').evaluate((el) => {
      const s = getComputedStyle(el, '::before');
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--v-magenta)';
      document.body.append(probe);
      const magenta = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { content: s.content, bg: s.backgroundColor, magenta };
    });
    expect(bar.content.toLowerCase()).toMatch(/^"chat"/);
    expect(bar.bg).toBe(bar.magenta);
  });

  test('el título de la sesión de la cabecera no se corta', async ({ page }) => {
    await boot(page, 'none', { stream: 'frozen', perm: '0' });
    const title = page.locator('.abar .abar__rename').first();
    await expect(title).toBeVisible();
    expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
  });

  test('el permiso deja pulsar «Permitir» a 1280x720', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openApp(page, { skin: 'verbos', motion: 'none', stream: 'frozen', perm: '1' });
    const allow = page.getByRole('button', { name: /Permitir/ }).first();
    await expect(allow).toBeVisible();
    await allow.click({ trial: true });
  });

  test('el loro lleva su tipo y publica su ánimo', async ({ page }) => {
    await boot(page, 'full', { stream: 'frozen' });
    const mascot = page.locator('.vbm[data-kind="verbos-loro"]').first();
    await expect(mascot).toBeVisible();
    await expect(mascot).toHaveAttribute('data-state', /running|waiting|idle|ok|error|killed/);
  });
});

/** El panel de verbos pide un chat de al menos 640 px y 760 de alto: solo aparece desde unos 1440x900. */
async function bootWide(page: Page, motion: Motion): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, { skin: 'verbos', motion, stream: 'frozen', perm: '0' });
}

test.describe('verbos y narrador', () => {
  test('el panel son nueve botones reales y la frase sigue al verbo elegido', async ({ page }) => {
    await bootWide(page, 'none');
    const panel = page.locator('.composer > .fx-vb-verbs');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button')).toHaveCount(9);
    await expect(panel.getByRole('button', { name: /^Mirar/ })).toHaveAttribute('aria-pressed', 'true');
    await panel.getByRole('button', { name: /^Hablar/ }).click();
    await expect(panel.getByRole('button', { name: /^Hablar/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.composer__input')).toBeFocused();
    await expect(page.locator('.composer > .fx-vb-sentence')).toContainText('Hablar');
  });

  test('el panel se puede recorrer con el teclado', async ({ page }) => {
    await bootWide(page, 'none');
    const first = page.locator('.fx-vb-verbs button').first();
    await first.focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.fx-vb-verbs button').nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.fx-vb-verbs button').nth(1)).toHaveAttribute('aria-pressed', 'true');
  });

  test('el panel y el bocadillo salen al cambiar de piel', async ({ page }) => {
    await bootWide(page, 'full');
    await expect(page.locator('.fx-vb-verbs')).toHaveCount(1);
    await openApp(page, { skin: 'glass', motion: 'full', stream: 'off' });
    await expect(page.locator('.fx-vb-verbs, .fx-vb-sentence, .fx-vb-bubble')).toHaveCount(0);
  });

  test('el bocadillo es una capa fija, oculta a lectores y sin puntero', async ({ page }) => {
    await bootWide(page, 'none');
    const bubble = page.locator('.fx-vb-bubble');
    await expect(bubble).toHaveCount(1, { timeout: 5000 });
    const info = await bubble.evaluate((el) => {
      const s = getComputedStyle(el);
      return { position: s.position, pointer: s.pointerEvents, hidden: el.getAttribute('aria-hidden'), inShell: !!el.closest('.shell') };
    });
    expect(info).toEqual({ position: 'fixed', pointer: 'none', hidden: 'true', inShell: false });
  });

  test('con un permiso pendiente la tarjeta cabe entera sin tapar el comando', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, { skin: 'verbos', motion: 'none', stream: 'frozen', perm: '1' });
    await expect(page.locator('.fx-vb-verbs')).toBeHidden();
    const geo = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)?.getBoundingClientRect();
      const cmd = r('.card__cmd');
      const act = r('.card__actions');
      const card = r('.card');
      const dock = r('.chat__dock');
      if (!cmd || !act || !card || !dock) return null;
      return { cmdBottom: cmd.bottom, actTop: act.top, cardBottom: card.bottom, dockBottom: dock.bottom };
    });
    expect(geo).not.toBeNull();
    expect(geo!.cmdBottom).toBeLessThanOrEqual(geo!.actTop + 1);
    expect(geo!.cardBottom).toBeLessThanOrEqual(geo!.dockBottom + 1);
  });

  test('axe no halla fallos graves con el panel de verbos', async ({ page }) => {
    await bootWide(page, 'none');
    await expect(page.locator('.fx-vb-verbs')).toBeVisible();
    expect(await serious(page)).toEqual([]);
  });
});
