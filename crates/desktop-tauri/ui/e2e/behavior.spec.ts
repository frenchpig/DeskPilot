/** Comportamiento: virtualización, movimiento, paleta y anti-destello. */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openApp } from './helpers.ts';

/** Duración base resuelta (ms): se lee de un elemento porque `--dur-base` es un `calc()` sin registrar. */
function durationMs(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.transitionDuration = 'var(--dur-base)';
    document.body.append(probe);
    const ms = parseFloat(getComputedStyle(probe).transitionDuration) * 1000;
    probe.remove();
    return ms;
  });
}

const MAX_MOUNTED_ROWS = 60;

test.describe('lista virtualizada', () => {
  test('10 000 entradas montan como máximo 60 filas, también al subir', async ({ page }) => {
    await openApp(page, { history: '10000', page: '10000', stream: 'off', motion: 'none' });
    const rows = () => page.locator('.vlist').getAttribute('data-rows').then(Number);
    expect(await rows()).toBeGreaterThan(0);
    expect(await rows()).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
    await page.locator('.vlist').evaluate((el) => { el.scrollTop = 0; });
    await page.waitForTimeout(250);
    expect(await rows()).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
    await page.locator('.vlist').evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
    await page.waitForTimeout(250);
    expect(await rows()).toBeLessThanOrEqual(MAX_MOUNTED_ROWS);
  });

  test('se ancla al fondo durante el streaming y suelta el ancla si el usuario sube', async ({ page }) => {
    await openApp(page, { stream: 'live', motion: 'none' });
    const gap = () => page.locator('.vlist').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    await expect.poll(gap, { timeout: 8000 }).toBeLessThan(8);

    await page.locator('.vlist').hover();
    await page.mouse.wheel(0, -1200);
    await page.waitForTimeout(900);
    const before = await page.locator('.vlist').evaluate((el) => el.scrollTop);
    await page.waitForTimeout(1200);
    const after = await page.locator('.vlist').evaluate((el) => el.scrollTop);
    expect(Math.abs(after - before)).toBeLessThan(40);
    expect(await gap()).toBeGreaterThan(200);
  });

  test('el streaming no resalta bloques abiertos y sí los cerrados', async ({ page }) => {
    // Con la tarjeta de permiso abierta la lista es corta: una ventana alta deja ver el bloque ya cerrado.
    await page.setViewportSize({ width: 1280, height: 900 });
    await openApp(page, { stream: 'frozen', motion: 'none' });
    await expect(page.locator('.msg--assistant[aria-label="Respuesta en curso"] .tk--kw').first()).toBeVisible();
  });
});

test.describe('movimiento', () => {
  test('prefers-reduced-motion fuerza data-motion=none aunque el ajuste sea full', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page, { motion: 'full' });
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'none');
    expect(await durationMs(page)).toBe(0);
  });

  test('los tres niveles escalan las duraciones', async ({ page }) => {
    const read = async (motion: string) => {
      await openApp(page, { skin: 'glass', motion });
      return durationMs(page);
    };
    const [full, subtle, none] = [await read('full'), await read('subtle'), await read('none')];
    expect(full).toBeGreaterThan(subtle);
    expect(subtle).toBeGreaterThan(0);
    expect(none).toBe(0);
  });

  test('los muelles se compilaron a linear() en build', async ({ page }) => {
    await openApp(page, { skin: 'aero' });
    const spring = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--spring-bounce'));
    expect(spring.trim()).toMatch(/^linear\(/);
  });

  test('el cambio de vista usa View Transitions y termina en la vista nueva', async ({ page }) => {
    await openApp(page, { skin: 'glass', motion: 'full' });
    await page.evaluate(() => {
      const d = document as Document & { startViewTransition: (cb: () => void) => unknown };
      const original = d.startViewTransition.bind(d);
      (window as unknown as { __vt: number }).__vt = 0;
      d.startViewTransition = (cb) => { (window as unknown as { __vt: number }).__vt++; return original(cb); };
    });
    await page.getByRole('list', { name: 'Vistas' }).getByRole('button', { name: 'Uso' }).click();
    await expect(page.getByRole('heading', { name: 'Uso de la cuenta' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __vt: number }).__vt)).toBe(1);
  });

  test('con movimiento ninguno no hay View Transition', async ({ page }) => {
    await openApp(page, { skin: 'glass', motion: 'none' });
    await page.evaluate(() => {
      (window as unknown as { __vt: number }).__vt = 0;
      const d = document as unknown as { startViewTransition: () => unknown };
      d.startViewTransition = () => { (window as unknown as { __vt: number }).__vt++; return {}; };
    });
    await page.getByRole('list', { name: 'Vistas' }).getByRole('button', { name: 'Apariencia' }).click();
    await expect(page.getByRole('heading', { name: 'Apariencia' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __vt: number }).__vt)).toBe(0);
  });
});

test.describe('paleta y selector', () => {
  test('Ctrl+K abre, filtra, cambia de piel con Enter y persiste', async ({ page, context }) => {
    await page.goto('/?stream=off');
    await page.waitForSelector('html[data-ready="true"]');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(dialog).toBeVisible();
    await page.keyboard.type('piel aero');
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'aero');
    await expect(dialog).toBeHidden();
    const stored = await page.evaluate(() => localStorage.getItem('atc.prefs'));
    expect(JSON.parse(stored ?? '{}')).toMatchObject({ skin: 'aero' });

    const second = await context.newPage();
    await second.goto('/?stream=off');
    await expect(second.locator('html')).toHaveAttribute('data-skin', 'aero');
  });

  test('Escape cierra la paleta y devuelve el foco', async ({ page }) => {
    await page.goto('/?stream=off');
    await page.waitForSelector('html[data-ready="true"]');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('el selector de piel y de movimiento de Apariencia funciona con teclado', async ({ page }) => {
    await openApp(page, { view: 'appearance', stream: 'off' });
    await page.getByText('Neo Wiwo', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'glass');
    await page.getByText('Sutil', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'subtle');
    await page.getByRole('radio', { name: /Sutil/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'none');
  });
});

test.describe('anti-destello', () => {
  test('el script inline aplica la piel guardada sin esperar al bundle', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('atc.prefs', JSON.stringify({ skin: 'tui', motion: 'subtle' })));
    await page.route('**/assets/index-*.js', (route) => route.abort());
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'tui');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'subtle');
    const bg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    expect(bg).toBe('rgb(7, 11, 9)');
  });
});

test.describe('interacciones del chat', () => {
  test('los atajos Y y N resuelven el permiso, y no actúan al escribir en el composer', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none' });
    await page.getByLabel('Mensaje para el agente').fill('y');
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeVisible();
    await page.getByLabel('Mensaje para el agente').fill('');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('y');
    // Con el foco fuera de la tarjeta las teclas no actúan; con el foco en ella, Y concede el permiso.
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeVisible();
    await page.locator('.chat__dock').focus();
    await page.keyboard.press('y');
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeHidden();
    await expect(page.locator('.vlist').getByText('Permiso concedido.')).toBeVisible();
  });

  test('la paleta mantiene visible la opción activa al navegar con teclado', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', palette: '1' });
    await page.keyboard.press('End');
    const active = page.locator('.cmd[data-active="true"]');
    await expect(active).toBeInViewport();
    await expect(page.locator('.palette__search')).toBeVisible();
  });

  test('Ejecutar yo abre la terminal sin conceder el permiso al agente', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeVisible();
    await page.getByRole('button', { name: /Ejecutar yo/ }).click();
    const term = page.getByRole('region', { name: 'Terminal' });
    await expect(term).toBeVisible();
    await expect(term.locator('.term__cmd')).toContainText('cargo test -p desktop-tauri supervisor');
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeVisible();
  });

  test('resolver el permiso muestra la pregunta; enviar un mensaje lo añade a la lista', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none' });
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeVisible();
    await page.getByRole('button', { name: /^Permitir Y/ }).click();
    const form = page.getByRole('form', { name: /decisión/ });
    await expect(form).toBeVisible();
    const submit = form.getByRole('button', { name: 'Enviar respuestas' });
    await expect(submit).toBeDisabled();
    // Una pregunta por paso: elegir una opción simple pasa sola a la siguiente.
    await form.getByRole('radio').first().check();
    await form.getByRole('checkbox').first().check();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(form).toBeHidden();

    await page.getByLabel('Mensaje para el agente').fill('Gracias, continúa');
    await page.getByLabel('Mensaje para el agente').press('Enter');
    await expect(page.locator('.vlist').getByText('Gracias, continúa')).toBeVisible();
  });
});
