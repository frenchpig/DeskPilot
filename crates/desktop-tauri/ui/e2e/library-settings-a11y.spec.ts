/** axe (sin violaciones serias ni críticas, con contraste) y capturas de las vistas de biblioteca y ajustes en las 4 pieles. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp, type Skin } from './helpers.ts';
import { installServiceStub } from './service-stub.ts';

const DIR = 'e2e/__screenshots__/f7';
const OWN = { session: 's3', markdown: '# Plan de esta sesión\n\n## Pasos\n\n- [ ] Paso uno\n- [ ] Paso dos\n\n## Riesgos\n\n1. Servicio antiguo.', path: null };

interface Scene {
  name: string;
  open(page: Page, skin: Skin): Promise<void>;
}

async function boot(page: Page, skin: Skin, extra: Record<string, string> = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, { skin, motion: 'none', stream: 'off', ...extra });
}

const SCENES: Scene[] = [
  {
    name: 'documentacion',
    open: async (page, skin) => {
      await boot(page, skin, { view: 'docs' });
      await page.getByRole('button', { name: /Arquitectura/ }).click();
      await expect(page.locator('.code__pre').first()).toHaveAttribute('data-highlighted', 'true');
    },
  },
  {
    name: 'planes',
    open: async (page, skin) => {
      await boot(page, skin);
      await page.keyboard.press('Alt+3');
      await installServiceStub(page, { ownPlan: OWN });
      await page.keyboard.press('F8');
      await expect(page.getByRole('region', { name: 'Visor de plan' }).getByRole('heading', { name: 'Plan de esta sesión' })).toBeVisible();
    },
  },
  {
    name: 'ajustes',
    open: async (page, skin) => {
      await boot(page, skin);
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: 'Claude' }).click();
      const input = page.locator('[data-field="claude.max_sessions"]').getByRole('textbox');
      await input.fill('12');
      await expect(page.locator('[data-field="claude.max_sessions"]')).toContainText('Sin guardar');
    },
  },
  {
    name: 'ajustes-riesgo',
    open: async (page, skin) => {
      await boot(page, skin);
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: 'Claude' }).click();
      await page.locator('[data-field="claude.permission_mode"]').getByRole('combobox').selectOption('bypassPermissions');
      await page.locator('[data-field="claude.permission_mode"]').getByRole('button', { name: 'Guardar' }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
    },
  },
  {
    name: 'instalacion',
    open: async (page, skin) => {
      await boot(page, skin);
      await installServiceStub(page);
      await page.keyboard.press('Alt+s');
      await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('button', { name: 'Instalación' }).click();
      await page.getByRole('button', { name: 'Aplicar los cambios…' }).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
    },
  },
  {
    name: 'apariencia',
    open: async (page, skin) => {
      await boot(page, skin);
      await page.keyboard.press('Alt+t');
      await page.getByText('Grande', { exact: true }).click();
      await expect(page.getByText('Sin guardar: tamaño.')).toBeVisible();
    },
  },
];

async function serious(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
}

for (const skin of SKINS) {
  for (const scene of SCENES) {
    test(`axe y captura ${skin}: ${scene.name}`, async ({ page }) => {
      await scene.open(page, skin);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${DIR}/${skin}-${scene.name}.png`, animations: 'disabled' });
      expect(await serious(page)).toEqual([]);
    });
  }
}
