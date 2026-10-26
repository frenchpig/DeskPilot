import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeIpc } from '../../mocks/fake-ipc.ts';
import { DEFAULT_STUB_SEED, createServiceStub, type StubService } from '../../mocks/service-stub.ts';
import type { SettingField } from './catalog.ts';
import { ConfigEditor } from './config-editor.svelte.ts';

let service: StubService;
let ipc: FakeIpc;
let editor: ConfigEditor;
const onSaved = vi.fn<(field: SettingField) => void>();

beforeEach(async () => {
  service = createServiceStub(DEFAULT_STUB_SEED);
  ipc = new FakeIpc(service.handlers);
  onSaved.mockClear();
  editor = new ConfigEditor({ onSaved });
  await editor.load(ipc);
});

describe('ConfigEditor', () => {
  it('carga las opciones, la ruta y la revisión del archivo', () => {
    expect(editor.phase).toBe('ready');
    expect(editor.fields.length).toBe(DEFAULT_STUB_SEED.fields.length);
    expect(editor.path).toBe(DEFAULT_STUB_SEED.path);
    expect(editor.revision).toBe(service.state.revision);
  });

  it('un fallo al cargar deja el motivo y el estado de error', async () => {
    const broken = new FakeIpc({ settings_get: () => { throw { code: 'unavailable', message: 'sin servicio' }; } });
    const fresh = new ConfigEditor();
    await fresh.load(broken);
    expect(fresh.phase).toBe('error');
    expect(fresh.loadError).toBe('sin servicio');
  });

  it('guarda un cambio previsualizando antes y con la revisión leída', async () => {
    editor.setDraft('claude.max_sessions', '12');
    expect(editor.isDirty('claude.max_sessions')).toBe(true);
    expect(editor.dirtyCount).toBe(1);
    expect(await editor.save(ipc, 'claude.max_sessions')).toBe('saved');
    expect(ipc.calls.map((c) => c.cmd).filter((c) => c !== 'settings_get')).toEqual(['settings_preview', 'settings_save']);
    expect(ipc.of('settings_save')[0]).toMatchObject({ section: 'claude', key: 'max_sessions', text: '12', reset: false, revision: 'rev-1', confirm_risk: false });
    expect(editor.field('claude.max_sessions')?.value).toBe('12');
    expect(editor.field('claude.max_sessions')?.modified).toBe(true);
    expect(editor.isDirty('claude.max_sessions')).toBe(false);
    expect(editor.revision).toBe('rev-2');
    expect(editor.feedback?.text).toBe('claude.max_sessions guardado. Se aplica al momento.');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('dice que un cambio de sesiones nuevas no toca las abiertas', async () => {
    editor.setDraft('claude.model', 'opus');
    await editor.save(ipc, 'claude.model');
    expect(editor.feedback?.text).toContain('Vale para las sesiones nuevas');
  });

  it('un valor inválido no se guarda y deja el motivo del servicio junto a la opción', async () => {
    editor.setDraft('claude.max_sessions', 'muchas');
    expect(await editor.save(ipc, 'claude.max_sessions')).toBe('invalid');
    expect(editor.errors['claude.max_sessions']).toBe('«muchas» no es un número entero');
    expect(ipc.of('settings_save')).toEqual([]);
    editor.setDraft('claude.max_sessions', '3');
    expect(editor.errors['claude.max_sessions']).toBeUndefined();
  });

  it('un cambio con riesgo pide confirmación y no guarda hasta recibirla', async () => {
    editor.setDraft('claude.permission_mode', 'bypassPermissions');
    expect(await editor.save(ipc, 'claude.permission_mode')).toBe('confirm');
    expect(editor.pending?.risk).toContain('quita las protecciones');
    expect(service.state.saves).toBe(0);
    expect(await editor.confirmPending(ipc)).toBe('saved');
    expect(ipc.of('settings_save')[0].confirm_risk).toBe(true);
    expect(editor.pending).toBeNull();
    expect(editor.field('claude.permission_mode')?.value).toBe('bypassPermissions');
  });

  it('cancelar el riesgo conserva lo escrito y no envía nada', async () => {
    editor.setDraft('codex.sandbox', 'danger-full-access');
    await editor.save(ipc, 'codex.sandbox');
    editor.cancelPending();
    expect(editor.pending).toBeNull();
    expect(editor.valueOf('codex.sandbox')).toBe('danger-full-access');
    expect(service.state.saves).toBe(0);
    expect(await editor.confirmPending(ipc)).toBe('error');
  });

  it('restaurar vuelve al valor por defecto', async () => {
    editor.setDraft('ui.notify', 'off');
    await editor.save(ipc, 'ui.notify');
    expect(editor.field('ui.notify')?.modified).toBe(true);
    expect(await editor.reset(ipc, 'ui.notify')).toBe('saved');
    expect(ipc.of('settings_save').at(-1)).toMatchObject({ reset: true, text: null });
    expect(editor.field('ui.notify')).toMatchObject({ value: 'bell', modified: false });
  });

  it('si el archivo cambió fuera de la app antes de guardar, no sobrescribe y muestra ambas versiones', async () => {
    editor.setDraft('claude.max_sessions', '12');
    service.externalEdit('claude', 'max_sessions', '5');
    expect(await editor.save(ipc, 'claude.max_sessions')).toBe('conflict');
    expect(ipc.of('settings_save')).toEqual([]);
    expect(editor.conflict).toEqual({ id: 'claude.max_sessions', mine: '12', theirs: '5' });
    expect(editor.revision).toBe(service.state.revision);
    expect(editor.field('claude.max_sessions')?.value).toBe('5');
  });

  it('un conflicto que llega al guardar (otra edición entre vista previa y guardado) se trata igual', async () => {
    const racing = new FakeIpc({
      ...service.handlers,
      settings_save: () => {
        service.externalEdit('ui', 'notify', 'off');
        return service.handlers.settings_save({ section: 'ui', key: 'notify', text: 'osc9', reset: false, revision: 'rev-1', confirm_risk: false });
      },
    });
    editor.setDraft('ui.notify', 'osc9');
    expect(await editor.save(racing, 'ui.notify')).toBe('conflict');
    expect(editor.conflict).toMatchObject({ mine: 'osc9', theirs: 'off' });
  });

  it('tras un conflicto se puede conservar el valor propio sobre la versión nueva o aceptar la ajena', async () => {
    editor.setDraft('claude.max_sessions', '12');
    service.externalEdit('claude', 'max_sessions', '5');
    await editor.save(ipc, 'claude.max_sessions');
    expect(await editor.keepMine(ipc)).toBe('saved');
    expect(editor.conflict).toBeNull();
    expect(editor.field('claude.max_sessions')?.value).toBe('12');

    editor.setDraft('ui.busy_tick_ms', '200');
    service.externalEdit('ui', 'busy_tick_ms', '90');
    await editor.save(ipc, 'ui.busy_tick_ms');
    editor.keepTheirs();
    expect(editor.conflict).toBeNull();
    expect(editor.isDirty('ui.busy_tick_ms')).toBe(false);
    expect(editor.field('ui.busy_tick_ms')?.value).toBe('90');
    expect(await editor.keepMine(ipc)).toBe('error');
  });

  it('descartar quita lo escrito y los avisos de esa opción', async () => {
    editor.setDraft('claude.max_sessions', 'x');
    await editor.save(ipc, 'claude.max_sessions');
    editor.discard('claude.max_sessions');
    expect(editor.valueOf('claude.max_sessions')).toBe('8');
    expect(editor.errors['claude.max_sessions']).toBeUndefined();
  });

  it('una recarga conserva lo escrito que sigue distinto y suelta lo que ya coincide', async () => {
    editor.setDraft('ui.notify', 'off');
    editor.setDraft('ui.busy_tick_ms', '120');
    await editor.load(ipc);
    expect(editor.drafts).toEqual({ 'ui.notify': 'off' });
  });

  it('una opción desconocida o sin revisión no se guarda', async () => {
    expect(await editor.save(ipc, 'nada.nada')).toBe('error');
    const empty = new ConfigEditor();
    expect(await empty.save(ipc, 'ui.notify')).toBe('error');
  });

  it('un fallo de red al guardar se muestra junto a la opción', async () => {
    const down = new FakeIpc({ ...service.handlers, settings_preview: () => { throw { kind: 'unavailable', message: 'puente caído' }; } });
    editor.setDraft('ui.notify', 'off');
    expect(await editor.save(down, 'ui.notify')).toBe('error');
    expect(editor.errors['ui.notify']).toBe('puente caído');
    expect(editor.saving).toBeNull();
  });
});
