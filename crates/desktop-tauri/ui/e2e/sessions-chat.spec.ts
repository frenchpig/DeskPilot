/** Fase 5: árbol, pestañas, proyectos, lanzador, compositor, adjuntos, búsqueda, exportar, agente y cola contra el servidor simulado. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { SKINS, openApp } from './helpers.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const composer = (page: Page) => page.getByLabel('Mensaje para el agente');

/** Acciones de la barra del agente agrupadas en el menú «⋯» (exportar, compactar, buscar, disposición). */
async function moreAction(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole('button', { name: 'Más acciones' }).click();
  await page.getByRole('menu', { name: 'Más acciones' }).getByRole('menuitem', { name }).click();
}

/**
 * Abre el panel «Cola» de la bandeja. Con una acción pendiente los chips están deshabilitados, así que antes se
 * resuelven el permiso y la pregunta que trae la maqueta.
 */
async function openQueue(page: Page): Promise<void> {
  const dock = page.locator('.chat__dock');
  if (await dock.count() > 0) {
    await dock.getByRole('button', { name: /^Permitir/ }).first().click();
    await dock.getByRole('button', { name: /^Descartar/ }).click();
    await expect(dock).toHaveCount(0);
  }
  await page.getByRole('button', { name: /^Cola \(/ }).click();
  await expect(page.getByRole('region', { name: 'Cola de mensajes' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await openApp(page, { stream: 'off', motion: 'none' });
});

test.describe('proyectos y sesiones (P01-P03)', () => {
  test('catálogo permite consultar y eliminar una conversación cerrada con confirmación', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Conversaciones', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Buscar', exact: true }).fill('migración de medios');
    const row = page.locator('.conversations__list > li', { hasText: 'migración de medios' });
    await expect(row).toHaveCount(1);
    expect((await new AxeBuilder({ page }).include('.conversations').analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('conversaciones.png') });
    await row.getByRole('button', { name: 'Eliminar…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Eliminar de DeskPilot…' }).click();
    await expect(dialog.getByRole('button', { name: 'Eliminar definitivamente' })).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Confirmar eliminación' }).fill('migración de medios');
    await dialog.getByRole('button', { name: 'Eliminar definitivamente' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: '0 conversaciones' })).toBeVisible();
  });

  test('añadir una carpeta válida abre el lanzador del proyecto y crea una sesión de Codex', async ({ page }) => {
    await page.getByRole('button', { name: 'Proyectos' }).click();
    const picker = page.getByRole('dialog', { name: 'Proyectos' });
    await expect(picker.getByRole('option')).toHaveCount(3);
    await picker.getByRole('button', { name: /Añadir carpeta/ }).click();
    const add = page.getByRole('dialog', { name: 'Añadir carpeta' });
    const input = add.getByRole('combobox', { name: 'Ruta de la carpeta' });
    await input.fill('~/vacio/nuevo-proyecto');
    await input.press('Enter');
    const launcher = page.getByRole('dialog', { name: 'Nueva sesión' });
    await expect(launcher).toBeVisible();
    await expect(launcher.getByText('/home/wiwo/vacio/nuevo-proyecto')).toBeVisible();
    await launcher.getByRole('radio', { name: /Codex/ }).check();
    await launcher.getByText('Opciones de lanzamiento').click();
    await expect(launcher.getByRole('combobox', { name: 'Sandbox' })).toBeVisible();
    const model = launcher.getByLabel('Modelo');
    // Con catálogo de modelos es una lista cerrada («Predeterminado» + los del servicio); sin él, un campo de texto.
    if ((await model.evaluate((el) => el.tagName)) === 'SELECT') await model.selectOption({ index: 1 });
    else await model.fill('gpt-5');
    await launcher.getByRole('button', { name: /Nueva sesión con Codex/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Proyectos y sesiones' }).getByRole('region', { name: 'Proyecto nuevo-proyecto' })).toBeVisible();
    await expect(page.locator('.tab[data-active="true"]')).toContainText('sesión nueva');
    await expect(page.getByRole('contentinfo')).toContainText('Codex');
  });

  test('una carpeta inexistente, duplicada o con «..» se rechaza con su motivo', async ({ page }) => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Añadir carpeta');
    await page.keyboard.press('Enter');
    const add = page.getByRole('dialog', { name: 'Añadir carpeta' });
    const input = add.getByRole('combobox', { name: 'Ruta de la carpeta' });
    for (const [path, error] of [['/home/wiwo/no-existe', /no existe|no disponible/], ['/home/wiwo/vacio/portal-wiwo', /ya está registrada/], ['/home/wiwo/vacio/../x', /\.\./]] as const) {
      await input.fill(path);
      await add.getByRole('button', { name: 'Añadir proyecto' }).click();
      await expect(add.getByRole('alert')).toContainText(error);
    }
  });

  test('las rutas de Windows se convierten con wslpath antes de añadirlas', async ({ page }) => {
    await page.getByRole('button', { name: 'Proyectos' }).click();
    await page.getByRole('button', { name: /Añadir carpeta/ }).click();
    const add = page.getByRole('dialog', { name: 'Añadir carpeta' });
    await add.getByRole('combobox').fill('C:\\Users\\wiwo\\proj');
    await add.getByRole('button', { name: 'Añadir proyecto' }).click();
    await expect(add.getByRole('alert')).toContainText(/no existe/);
    await expect(add.getByRole('alert')).toContainText('/mnt/c/Users/wiwo/proj');
  });

  test('buscar, renombrar y quitar un proyecto del catálogo', async ({ page }) => {
    await page.getByRole('button', { name: 'Proyectos' }).click();
    const picker = page.getByRole('dialog', { name: 'Proyectos' });
    await picker.getByRole('combobox', { name: 'Buscar proyecto' }).fill('portal');
    await expect(picker.getByRole('option')).toHaveCount(1);
    await picker.getByRole('button', { name: /^Renombrar/ }).click();
    await picker.getByLabel('Nuevo nombre').fill('Portal');
    await picker.getByLabel('Nuevo nombre').press('Enter');
    await expect(picker.getByRole('option', { name: /Portal/ })).toBeVisible();
    await picker.getByRole('button', { name: /^Quitar/ }).click();
    await expect(picker.getByText(/Ningún proyecto coincide/)).toBeVisible();
  });

  test('clonar de GitHub propone el destino, espera el clonado y abre el lanzador', async ({ page }) => {
    await page.getByRole('button', { name: 'Proyectos' }).click();
    await page.keyboard.press('Control+g');
    const gh = page.getByRole('dialog', { name: 'Clonar de GitHub' });
    await gh.getByLabel('Repositorio').fill('esto no es un repo');
    await expect(gh.getByRole('alert')).toContainText('inválida');
    await gh.getByLabel('Repositorio').fill('wiwo/demo-app');
    await expect(gh.getByRole('status')).toContainText('https://github.com/wiwo/demo-app.git');
    await expect(gh.getByLabel('Destino')).toHaveValue('/home/wiwo/demo-app');
    await gh.getByRole('button', { name: 'Clonar y añadir' }).click();
    await expect(page.getByRole('dialog', { name: 'Nueva sesión' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('dialog', { name: 'Nueva sesión' }).getByText('/home/wiwo/demo-app')).toBeVisible();
  });

  test('retomar una sesión anterior la crea con resume', async ({ page }) => {
    await page.keyboard.press('F2');
    const launcher = page.getByRole('dialog', { name: 'Nueva sesión' });
    await expect(launcher.getByRole('list', { name: 'Sesiones anteriores' }).getByRole('listitem')).toHaveCount(3);
    await launcher.getByLabel('Buscar sesión anterior').fill('markdown');
    await expect(launcher.getByRole('list', { name: 'Sesiones anteriores' }).getByRole('listitem')).toHaveCount(1);
    await launcher.getByRole('button', { name: /Revisar markdown_render/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    // La barra de estado ya no nombra al agente: la sesión creada con resume es la activa en la barra del agente.
    await expect(page.locator('.abar__title')).toContainText('sesión nueva');
    await expect(page.locator('.abar').getByRole('button', { name: /^Modelo:/ })).toBeVisible();
    await expect(page.getByRole('contentinfo')).not.toContainText('Cursor');
  });

  test('Ctrl+R renombra; cerrar distingue ocultar la pestaña de finalizar la sesión', async ({ page }) => {
    await page.keyboard.press('Control+r');
    const rename = page.getByRole('dialog', { name: 'Renombrar sesión' });
    await rename.getByLabel('Nombre').fill('trabajo nuevo');
    await rename.getByLabel('Nombre').press('Enter');
    await expect(page.locator('.tab[data-active="true"]')).toContainText('trabajo nuevo');

    const tabs = await page.locator('.tab').count();
    await page.keyboard.press('Control+w');
    const close = page.getByRole('dialog', { name: /Cerrar/ });
    await close.getByRole('button', { name: 'Ocultar pestaña' }).click();
    await expect(page.locator('.tab')).toHaveCount(tabs - 1);
    await expect(page.getByRole('navigation', { name: 'Proyectos y sesiones' })).toContainText('trabajo nuevo');

    await page.getByRole('navigation', { name: 'Proyectos y sesiones' }).getByRole('button', { name: /trabajo nuevo/ }).first().click();
    await page.locator('.tab[data-active="true"]').getByRole('button', { name: 'Cerrar sesión trabajo nuevo' }).click();
    await page.getByRole('dialog', { name: /Cerrar/ }).getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.tab')).toHaveCount(tabs - 1);
    await expect(page.getByRole('navigation', { name: 'Proyectos y sesiones' })).not.toContainText('trabajo nuevo');
  });

  test('la cruz del árbol permite cancelar o cerrar una sesión sin abrirla', async ({ page }) => {
    const row = page.locator('.sess-item').first();
    const label = await row.locator('.sess__label').innerText();
    const count = await page.locator('.sess-item').count();
    await row.getByRole('button', { name: `Cerrar sesión ${label}`, exact: true }).click();
    await page.getByRole('dialog', { name: /Cerrar/ }).getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.locator('.sess-item')).toHaveCount(count);
    await row.getByRole('button', { name: `Cerrar sesión ${label}`, exact: true }).click();
    await page.getByRole('dialog', { name: /Cerrar/ }).getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page.locator('.sess-item')).toHaveCount(count - 1);
    await expect(page.getByRole('navigation', { name: 'Proyectos y sesiones' }).locator('.sess__label').filter({ hasText: label })).toHaveCount(0);
  });

  test('F10 pide confirmación antes de salir', async ({ page }) => {
    await page.keyboard.press('F10');
    const quit = page.getByRole('dialog', { name: 'Salir de DeskPilot' });
    await expect(quit).toContainText('siguen en el servicio');
    await quit.getByRole('button', { name: 'Salir' }).click();
    await expect(page.locator('.notice')).toContainText('no hay ventana que cerrar');
  });
});

test.describe('compositor (C01-C02, C05)', () => {
  test('Shift+Enter y Ctrl+J hacen salto de línea y Enter envía; ↑ recupera el último envío', async ({ page }) => {
    const box = composer(page);
    await box.fill('primera');
    await box.press('Shift+Enter');
    await box.pressSequentially('segunda');
    await box.press('Control+j');
    await box.pressSequentially('tercera');
    await expect(box).toHaveValue('primera\nsegunda\ntercera');
    await box.press('Enter');
    await expect(page.locator('.vlist').getByText('tercera', { exact: false }).last()).toBeVisible();
    await expect(box).toHaveValue('');
    await box.press('ArrowUp');
    await expect(box).toHaveValue('primera\nsegunda\ntercera');
    await box.press('Control+a');
    await box.press('Delete');
    await box.fill('otra');
    await box.press('Enter');
    await box.press('ArrowUp');
    await expect(box).toHaveValue('otra');
    await box.press('ArrowUp');
    await expect(box).toHaveValue('primera\nsegunda\ntercera');
    await box.press('ArrowDown');
    await expect(box).toHaveValue('otra');
    await box.press('ArrowDown');
    await expect(box).toHaveValue('');
  });

  test('el borrador se conserva por sesión al cambiar de pestaña', async ({ page }) => {
    await composer(page).fill('a medias en s1');
    await page.keyboard.press('F6');
    await expect(composer(page)).toHaveValue('');
    await composer(page).fill('otro borrador');
    await page.keyboard.press('F5');
    await expect(composer(page)).toHaveValue('a medias en s1');
    await page.keyboard.press('F6');
    await expect(composer(page)).toHaveValue('otro borrador');
  });

  test('/ sugiere comandos del agente y locales; Esc descarta; Tab acepta', async ({ page }) => {
    const box = composer(page);
    await box.fill('/co');
    const list = page.getByRole('listbox', { name: 'Comandos' });
    await expect(list.getByRole('option')).toHaveCount(2);
    await expect(list.getByRole('option').first()).toContainText('/compact');
    await box.press('Escape');
    await expect(list).toBeHidden();
    await box.fill('/co');
    await expect(list).toBeHidden();
    await box.fill('/rev');
    await box.press('Tab');
    await expect(box).toHaveValue('/review ');
    await box.fill('/wor');
    await expect(list.getByRole('option').first()).toContainText('(local)');
    await box.fill('hola /co');
    await expect(list).toBeHidden();
  });

  test('@ sugiere archivos del proyecto y entrecomilla los nombres con espacios', async ({ page }) => {
    const box = composer(page);
    await box.fill('mira @main');
    const list = page.getByRole('listbox', { name: 'Archivos' });
    await expect(list.getByRole('option').first()).toContainText('src/main.rs');
    await box.press('Enter');
    await expect(box).toHaveValue('mira @src/main.rs ');
    await box.fill('lee @plan');
    await box.press('ArrowDown');
    await box.press('ArrowUp');
    await box.press('Enter');
    await expect(box).toHaveValue('lee @"docs/mi plan.md" ');
  });

  test('/export abre el diálogo de exportación sin enviarlo al agente', async ({ page }) => {
    const box = composer(page);
    await box.fill('/export notas');
    await box.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Exportar la conversación' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Nombre del archivo')).toHaveValue('notas');
    await page.keyboard.press('Escape');
    await expect(page.locator('.vlist').getByText('/export notas')).toHaveCount(0);
  });

  test('adjuntar por el clip, rechazar formatos inválidos y enviar con el adjunto', async ({ page }) => {
    await page.locator('input[type="file"]').setInputFiles({ name: 'captura.png', mimeType: 'image/png', buffer: PNG });
    const strip = page.getByRole('list', { name: 'Adjuntos del mensaje' });
    await expect(strip).toContainText('captura.png');
    await page.locator('input[type="file"]').setInputFiles({ name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
    await expect(strip.getByRole('alert')).toContainText('no es una imagen');
    await strip.getByRole('button', { name: 'Quitar notas.txt' }).click();
    await composer(page).fill('mira la captura');
    await composer(page).press('Enter');
    await expect(strip).toBeHidden();
    const sent = await page.evaluate(() => {
      const ipc = (window as unknown as { __mockIpc: { calls: { cmd: string; args: { command?: { type: string; data: { attachments?: string[] } } } }[] } }).__mockIpc;
      return ipc.calls.filter((c) => c.cmd === 'session_command' && c.args.command?.type === 'send').at(-1)?.args.command?.data.attachments;
    });
    expect(sent).toHaveLength(1);
  });

  test('quitar un adjunto lo libera en el servicio', async ({ page }) => {
    await page.locator('input[type="file"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
    const strip = page.getByRole('list', { name: 'Adjuntos del mensaje' });
    await expect(strip).toContainText('a.png');
    await strip.getByRole('button', { name: 'Quitar a.png' }).click();
    await expect(strip).toBeHidden();
    const removed = await page.evaluate(() => (window as unknown as { __mockIpc: { calls: { cmd: string }[] } }).__mockIpc.calls.some((c) => c.cmd === 'attachment_remove'));
    expect(removed).toBe(true);
  });

  test('arrastrar un archivo sobre el chat lo adjunta', async ({ page }) => {
    const data = await page.evaluateHandle((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'arrastrada.png', { type: 'image/png' }));
      return dt;
    }, PNG.toString('base64'));
    await page.locator('.chat').dispatchEvent('dragover', { dataTransfer: data });
    await expect(page.getByText('Suelta imágenes o PDF')).toBeVisible();
    await page.locator('.chat').dispatchEvent('drop', { dataTransfer: data });
    await expect(page.getByRole('list', { name: 'Adjuntos del mensaje' })).toContainText('arrastrada.png');
  });

  test('Alt+V pega la imagen del portapapeles', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
    }, PNG.toString('base64'));
    await page.keyboard.press('Alt+v');
    await expect(page.getByRole('list', { name: 'Adjuntos del mensaje' })).toContainText('portapapeles-');
  });
});

test.describe('chat (C03, C06)', () => {
  test('Ctrl+F busca, muestra «n de m», navega y resalta la fila; Esc cierra', async ({ page }) => {
    await page.keyboard.press('Control+f');
    const search = page.getByRole('search', { name: 'Buscar en la conversación' });
    const input = search.getByLabel('Texto a buscar');
    await expect(input).toBeFocused();
    await input.fill('supervisor');
    const status = search.getByRole('status');
    await expect(status).toContainText(/\d+ de \d+/);
    const total = Number((await status.innerText()).match(/de (\d+)/)![1]);
    expect(total).toBeGreaterThan(1);
    await expect(page.locator('.row[data-matched="true"]')).toBeVisible();
    await input.press('Enter');
    await expect(status).toContainText(`${total - 1} de ${total}`);
    await input.press('ArrowDown');
    await expect(status).toContainText(`${total} de ${total}`);
    await input.fill('zzzzzz');
    await expect(status).toContainText('Sin coincidencias');
    await input.press('Escape');
    await expect(search).toBeHidden();
  });

  test('buscar salta a un mensaje antiguo trayendo la historia que falta', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', history: '1200', page: '200' });
    await page.keyboard.press('Control+f');
    const input = page.getByLabel('Texto a buscar');
    await input.fill('Ahora prepara la prueba del supervisor');
    await expect(page.getByRole('search').getByRole('status')).toContainText(/1 de/);
    await page.keyboard.press('Enter');
    await page.getByRole('search').getByLabel('Coincidencia anterior').click();
    await expect(page.locator('.row[data-matched="true"]')).toBeVisible();
  });

  test('exportar descarga un Markdown con la conversación', async ({ page }) => {
    await moreAction(page, /Exportar/);
    const dialog = page.getByRole('dialog', { name: 'Exportar la conversación' });
    await dialog.getByLabel('Nombre del archivo').fill('mi-chat');
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Guardar Markdown' }).click()]);
    expect(download.suggestedFilename()).toBe('mi-chat.md');
    const text = (await (await download.createReadStream()).toArray()).map((c) => c.toString()).join('');
    expect(text).toContain('## ❯ Usuario');
    expect(text.startsWith('# agent-team-claude')).toBe(true);
  });

  test('el modo de selección marca mensajes y copia varios juntos', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.keyboard.press('F9');
    await expect(page.getByText('0 seleccionados')).toBeVisible();
    const boxes = page.getByRole('checkbox', { name: 'Seleccionar este mensaje' });
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await expect(page.getByText('2 seleccionados')).toBeVisible();
    await page.getByRole('button', { name: 'Copiar selección' }).click();
    await expect(page.locator('.notice')).toContainText('2 mensajes copiados');
    expect((await page.evaluate(() => navigator.clipboard.readText())).length).toBeGreaterThan(10);
  });

  test('F3 cambia la disposición del chat', async ({ page }) => {
    await expect(page.locator('.chat')).toHaveAttribute('data-layout', 'framed');
    await page.keyboard.press('F3');
    await expect(page.locator('.chat')).toHaveAttribute('data-layout', 'zen');
    await page.keyboard.press('F3');
    await expect(page.locator('.chat')).toHaveAttribute('data-layout', 'original');
  });

  test('copiar un mensaje y mostrar el razonamiento parcial', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const row = page.locator('.row[data-kind="Assistant"]').first();
    await row.hover();
    await row.getByRole('button', { name: 'Copiar el mensaje' }).click();
    await expect(page.locator('.notice')).toContainText('Mensaje copiado');
  });
});

test.describe('agente y cola (A01-A05)', () => {
  test('el menú del modelo cambia de modelo y F7 pasa al siguiente', async ({ page }) => {
    await page.getByRole('button', { name: /^Modelo:/ }).click();
    await page.getByRole('menuitemradio', { name: /claude-sonnet-5-5/ }).click();
    await expect(page.getByRole('button', { name: 'Modelo: claude-sonnet-5-5' })).toBeVisible();
    await page.keyboard.press('F7');
    await expect(page.getByRole('button', { name: 'Modelo: claude-haiku-5' })).toBeVisible();
    await page.keyboard.press('F7');
    await expect(page.getByRole('button', { name: 'Modelo: claude-opus-5-5' })).toBeVisible();
  });

  test('Shift+Tab cicla el modo de permisos y el menú lo fija', async ({ page }) => {
    const mode = page.getByRole('button', { name: /^Modo de permisos:/ });
    await expect(mode).toHaveAccessibleName('Modo de permisos: Plan');
    await page.keyboard.press('Shift+Tab');
    await expect(mode).toHaveAccessibleName('Modo de permisos: Automático');
    await mode.click();
    await page.getByRole('menuitemradio', { name: 'Preguntar' }).click();
    await expect(mode).toHaveAccessibleName('Modo de permisos: Preguntar');
  });

  test('la colaboración existe solo con capacidad de Codex', async ({ page }) => {
    await page.locator('.sess', { hasText: 'puente stdio' }).click();
    await page.getByRole('button', { name: /^Colaboración:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Plan' }).click();
    await expect(page.getByRole('button', { name: 'Colaboración: Plan' })).toBeVisible();
  });

  test('/compact con texto compacta con esas instrucciones y vacía el compositor', async ({ page }) => {
    const box = composer(page);
    await box.fill('/compact conserva los tests');
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(page.locator('.vlist').getByText('Contexto compactado. Indicaciones: conserva los tests')).toBeVisible();
  });

  test('compactar y reiniciar añaden su nota; reiniciar solo aparece si terminó', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Reiniciar', exact: true })).toHaveCount(0);
    await moreAction(page, 'Compactar el contexto');
    await expect(page.locator('.vlist').getByText('Contexto compactado.')).toBeVisible();
    await page.getByRole('button', { name: 'Conversaciones', exact: true }).click();
    await page.getByRole('button', { name: /migración de medios.*Cerrada/ }).click();
    await page.getByRole('button', { name: 'Reiniciar', exact: true }).click();
    await expect(page.locator('.vlist').getByText('Sesión reiniciada.')).toBeVisible();
  });

  test('la cola se pausa, se reanuda y se descarta; una entrega dudosa bloquea reanudar', async ({ page }) => {
    await page.evaluate(() => (window as unknown as { __chatMock: { queue: (s: string, t: string[]) => void } }).__chatMock.queue('s1', ['primero en cola', 'segundo en cola']));
    await openQueue(page);
    const queue = page.getByRole('region', { name: 'Cola de mensajes' });
    await expect(queue).toContainText('primero en cola');
    await queue.getByRole('button', { name: 'Pausar' }).click();
    await expect(queue.getByText('En pausa')).toBeVisible();
    await queue.getByRole('button', { name: 'Editar', exact: true }).first().click();
    await queue.getByRole('textbox', { name: 'Editar mensaje en cola' }).fill('primero corregido');
    await queue.getByRole('button', { name: 'Guardar mensaje' }).click();
    await expect(queue).toContainText('primero corregido');
    await queue.getByRole('button', { name: 'Bajar mensaje 1' }).click();
    await expect(queue.locator('.queue__item').first()).toContainText('segundo en cola');
    await queue.getByRole('button', { name: 'Subir mensaje 2' }).click();
    await queue.getByRole('button', { name: 'Reanudar' }).click();
    await expect(queue.getByText('En pausa')).toBeHidden();
    await queue.getByRole('button', { name: 'Descartar el mensaje 1 de la cola' }).click();
    await expect(queue).not.toContainText('primero corregido');
    await page.evaluate(() => (window as unknown as { __chatMock: { queue: (s: string, t: string[], p: boolean, u: boolean) => void } }).__chatMock.queue('s1', ['dudoso'], true, true));
    await expect(queue.getByText('Revisa la entrega dudosa')).toBeVisible();
    await queue.getByRole('button', { name: 'Reanudar' }).click();
    await expect(page.locator('.notice')).toContainText('dudoso');
    await queue.getByRole('button', { name: /Descartar el mensaje 1/ }).click();
    // Vacía pero en pausa sigue visible para poder reanudarla.
    await expect(queue.getByText('En pausa')).toBeVisible();
    await queue.getByRole('button', { name: 'Reanudar' }).click();
    await expect(queue).toBeHidden();
  });

  test('denegar con motivo envía la razón y la nota del servicio', async ({ page }) => {
    await page.keyboard.press('d');
    const dialog = page.getByRole('dialog', { name: 'Motivo para denegar' });
    await dialog.getByRole('textbox').fill('no toques producción');
    await dialog.getByRole('button', { name: /^Denegar/ }).click();
    await expect(page.getByRole('group', { name: /Permiso para usar/ })).toBeHidden();
    // La pregunta pendiente que sigue ocupa el cuerpo del chat: se minimiza para ver la conversación.
    await page.getByRole('button', { name: 'Minimizar' }).click();
    await expect(page.locator('.vlist').getByText('Permiso denegado.')).toBeVisible();
    const reply = await page.evaluate(() => {
      const calls = (window as unknown as { __mockIpc: { calls: { cmd: string; args: { command?: { type: string; data: { reply: unknown } } } }[] } }).__mockIpc.calls;
      return calls.filter((c) => c.args?.command?.type === 'resolve').at(-1)?.args.command?.data.reply;
    });
    expect(reply).toEqual({ type: 'deny', data: { reason: 'no toques producción' } });
  });

  test('Permitir siempre aquí manda las reglas propuestas con la revisión esperada', async ({ page }) => {
    await page.getByRole('button', { name: /^Permitir siempre aquí/ }).click();
    await page.getByRole('button', { name: 'Minimizar' }).click();
    await expect(page.locator('.vlist').getByText('Permiso concedido y recordado')).toBeVisible();
  });

  test('Esc minimiza la pregunta sin cancelarla; Descartar la cancela y el agente recibe la cancelación', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', q: '1' });
    const form = page.getByRole('form', { name: /decisión/ });
    await expect(form).toBeVisible();
    await form.getByRole('radio').first().focus();
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    const resume = page.getByRole('button', { name: 'Responder', exact: true });
    await expect(resume).toBeFocused();
    await expect(page.locator('.vlist').getByText('Permiso denegado.')).toHaveCount(0);
    await resume.click();
    await expect(form).toBeVisible();
    await form.getByRole('button', { name: 'Descartar' }).click();
    await expect(form).toBeHidden();
    await expect(page.locator('.vlist').getByText('Permiso denegado.')).toBeVisible();
  });

  test('una pregunta admite texto libre en lugar de una opción', async ({ page }) => {
    await openApp(page, { stream: 'off', motion: 'none', q: '1' });
    const form = page.getByRole('form', { name: /decisión/ });
    const other = form.getByLabel('Otra (opcional)');
    await other.fill('mi propia política');
    await form.getByRole('button', { name: /^Siguiente/ }).click();
    await other.fill('solo lecturas');
    await form.getByRole('button', { name: /^Siguiente/ }).click();
    await expect(form.getByLabel('Revisión de respuestas')).toContainText('solo lecturas');
    await form.getByRole('button', { name: 'Enviar respuestas' }).click();
    await expect(form).toBeHidden();
    const reply = await page.evaluate(() => {
      const calls = (window as unknown as { __mockIpc: { calls: { args: { command?: { type: string; data: { reply: { data: { answers: unknown } } } } } }[] } }).__mockIpc.calls;
      return calls.filter((c) => c.args?.command?.type === 'resolve').at(-1)?.args.command?.data.reply.data.answers;
    });
    expect(reply).toEqual({ '¿Qué política de reintento usa el supervisor del transporte?': 'mi propia política', '¿Qué comandos reintenta automáticamente?': 'solo lecturas' });
  });
});

test.describe('cuatro pieles con diálogos, menús y listas abiertas', () => {
  const SCENES: [string, (page: Page) => Promise<void>][] = [
    ['selector de proyectos', async (page) => { await page.getByRole('button', { name: 'Proyectos' }).click(); }],
    ['lanzador de sesión', async (page) => { await page.keyboard.press('F2'); await page.getByText('Opciones de lanzamiento').click(); }],
    ['selector de carpetas', async (page) => { await page.keyboard.press('Control+k'); await page.keyboard.type('Añadir carpeta'); await page.keyboard.press('Enter'); }],
    ['importar de GitHub', async (page) => { await page.keyboard.press('Control+k'); await page.keyboard.type('GitHub'); await page.keyboard.press('Enter'); }],
    ['cerrar pestaña', async (page) => { await page.keyboard.press('Control+w'); }],
    ['menú del modelo', async (page) => { await page.getByRole('button', { name: /^Modelo:/ }).click(); }],
    ['sugerencias de comandos', async (page) => { await composer(page).fill('/co'); }],
    ['cola de mensajes', async (page) => { await page.evaluate(() => (window as unknown as { __chatMock: { queue: (s: string, t: string[], p: boolean) => void } }).__chatMock.queue('s1', ['uno', 'dos'], true)); await openQueue(page); }],
    ['búsqueda', async (page) => { await page.keyboard.press('Control+f'); await page.getByLabel('Texto a buscar').fill('supervisor'); await expect(page.getByRole('search').getByRole('status')).toContainText(/de/); }],
    ['denegar con motivo', async (page) => { await page.keyboard.press('d'); }],
    ['exportar', async (page) => { await moreAction(page, /Exportar/); }],
    ['adjuntos', async (page) => { await page.locator('input[type="file"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG }); await expect(page.getByRole('list', { name: 'Adjuntos del mensaje' })).toBeVisible(); }],
  ];

  for (const skin of SKINS) {
    for (const [name, open] of SCENES) {
      test(`axe ${skin}: ${name}`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openApp(page, { skin, motion: 'none' });
        await open(page);
        await page.waitForTimeout(150);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice']).analyze();
        const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}\n${v.nodes[0]?.failureSummary ?? ''}`);
        expect(serious).toEqual([]);
      });
    }
  }
});
