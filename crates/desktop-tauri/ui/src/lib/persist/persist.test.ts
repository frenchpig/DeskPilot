// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcClient } from '../ipc/client.ts';
import type { SessionSummary } from '../types.ts';
import { sessions, settings, startRuntime } from '../stores/index.ts';
import { SessionsStore } from '../stores/sessions.svelte.ts';
import { hydrateUi } from './controller.svelte.ts';
import { flushAll, onFlush } from './flush.ts';
import { closeSyncChannel, installReloadShortcut, reloadUi } from './reload.ts';
import { loadUiState, MAX_ANCHORS, MAX_TABS, parseAnchor, parseUiState, saveUiState, UI_STATE_KEY, UI_STATE_VERSION } from './state.ts';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const envelope = (data: unknown, v: number = UI_STATE_VERSION) => JSON.stringify({ v, data });

describe('estado de la interfaz guardado', () => {
  it('ida y vuelta con todos los campos', () => {
    const storage = new MemoryStorage();
    const state = {
      view: 'usage', sideOpen: false, treeOpen: true, openTabs: ['a', 'b'], activeId: 'b',
      scroll: { a: { bottom: true, seq: null, offset: 0 }, b: { bottom: false, seq: 12, offset: 34 } },
    };
    expect(saveUiState(state, storage)).toBe(true);
    expect(loadUiState(storage)).toEqual(state);
  });

  it('sin nada guardado, con un valor vacío o sin almacenamiento da null', () => {
    expect(loadUiState(new MemoryStorage())).toBeNull();
    const empty = new MemoryStorage();
    empty.setItem(UI_STATE_KEY, '');
    expect(loadUiState(empty)).toBeNull();
    expect(loadUiState(null)).toBeNull();
    expect(saveUiState({ view: 'chat' }, null)).toBe(false);
  });

  it('JSON corrupto o con otra forma da null', () => {
    for (const text of ['{no json', 'null', '[]', '"x"', envelope('texto'), envelope(null), JSON.stringify({ data: {} })]) {
      const storage = new MemoryStorage();
      storage.setItem(UI_STATE_KEY, text);
      expect(loadUiState(storage), text).toBeNull();
    }
  });

  it('otra versión del esquema se descarta', () => {
    const storage = new MemoryStorage();
    storage.setItem(UI_STATE_KEY, envelope({ view: 'chat' }, UI_STATE_VERSION + 1));
    expect(loadUiState(storage)).toBeNull();
    storage.setItem(UI_STATE_KEY, envelope({ view: 'chat' }, UI_STATE_VERSION - 1));
    expect(loadUiState(storage)).toBeNull();
  });

  it('un campo inválido se omite sin invalidar los demás', () => {
    const state = parseUiState({
      v: UI_STATE_VERSION,
      data: { view: 7, sideOpen: 'si', treeOpen: false, openTabs: ['a', '', 3, 'a', 'b'], activeId: 5, scroll: [] },
    });
    expect(state).toEqual({ treeOpen: false, openTabs: ['a', 'b'] });
  });

  it('acota pestañas y anclas, y descarta anclas mal formadas', () => {
    const tabs = Array.from({ length: MAX_TABS + 10 }, (_, i) => `t${i}`);
    const scroll = Object.fromEntries(Array.from({ length: MAX_ANCHORS + 5 }, (_, i) => [`s${i}`, { bottom: false, seq: i, offset: 1 }]));
    scroll.mala = { bottom: false, seq: -1, offset: 0 } as never;
    const state = parseUiState({ v: UI_STATE_VERSION, data: { openTabs: tabs, scroll } });
    expect(state?.openTabs).toHaveLength(MAX_TABS);
    expect(Object.keys(state?.scroll ?? {})).toHaveLength(MAX_ANCHORS);
    expect(state?.scroll?.mala).toBeUndefined();
  });

  it('parseAnchor normaliza y rechaza', () => {
    expect(parseAnchor({ bottom: true, seq: 9, offset: 9 })).toEqual({ bottom: true, seq: null, offset: 0 });
    expect(parseAnchor({ bottom: false, seq: 4, offset: 2.6 })).toEqual({ bottom: false, seq: 4, offset: 3 });
    for (const bad of [null, 1, {}, { bottom: false }, { bottom: false, seq: 1.5, offset: 0 }, { bottom: false, seq: 1, offset: Infinity }]) {
      expect(parseAnchor(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('un almacenamiento que lanza no rompe la lectura ni la escritura', () => {
    const broken = { getItem: () => { throw new Error('denegado'); }, setItem: () => { throw new Error('cuota'); } };
    expect(loadUiState(broken)).toBeNull();
    expect(saveUiState({ view: 'chat' }, broken)).toBe(false);
  });
});

describe('vaciados', () => {
  it('ejecuta todos aunque uno falle, y se pueden quitar', () => {
    const a = vi.fn(() => { throw new Error('roto'); });
    const b = vi.fn();
    const offA = onFlush(a);
    const offB = onFlush(b);
    flushAll();
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
    offA();
    offB();
    flushAll();
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('recargar la interfaz', () => {
  it('guarda, cierra el canal y recarga, en ese orden', () => {
    const calls: string[] = [];
    reloadUi({ flush: () => calls.push('flush'), stopSync: () => calls.push('stop'), reload: () => calls.push('reload') });
    expect(calls).toEqual(['flush', 'stop', 'reload']);
  });

  it('cerrar el canal llama a la función de parada del cliente una sola vez', async () => {
    expect(closeSyncChannel()).toBe(false);
    const stop = vi.fn();
    const ipc = {
      kind: 'mock',
      start: vi.fn(async () => stop),
      call: vi.fn(async () => ({ keys: {} })),
    } as unknown as IpcClient;
    await startRuntime(ipc);
    expect(closeSyncChannel()).toBe(true);
    closeSyncChannel();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+Shift+R recarga; otras teclas no', () => {
    const target = new EventTarget();
    const reload = vi.fn();
    const off = installReloadShortcut(target, reload);
    const press = (init: KeyboardEventInit) => {
      const e = new KeyboardEvent('keydown', { cancelable: true, ...init });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(press({ key: 'R', code: 'KeyR', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(press({ key: 'r', code: 'KeyR', ctrlKey: true })).toBe(false);
    expect(press({ key: 'R', code: 'KeyR', shiftKey: true })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    off();
    press({ key: 'R', code: 'KeyR', ctrlKey: true, shiftKey: true });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

const summary = (id: string, status: SessionSummary['status'] = 'idle'): SessionSummary => ({
  id, label: id, project: 'p', cwd: `/w/${id}`, agent: 'claude', status, active_agents: 0, revision: 1,
  capabilities: { compact: true, permissions: true, questions: true, images: true, model_selection: true, collaboration_mode: true, accepts_while_busy: true },
  end_reason: null, end_detail: null, silent_since: null,
});

describe('restaurar pestañas en el store de sesiones', () => {
  it('conserva el orden y la sesión activa, y descarta las que ya no existen', () => {
    const s = new SessionsStore();
    s.restore(['c', 'x', 'a'], 'a');
    s.set([summary('a'), summary('b'), summary('c')]);
    expect(s.openTabs).toEqual(['c', 'a']);
    expect(s.activeId).toBe('a');
    expect(s.hydrated).toBe(true);
  });

  it('sin nada recordado abre las vivas, como antes', () => {
    const s = new SessionsStore();
    s.set([summary('a'), summary('b', 'ended')]);
    expect(s.openTabs).toEqual(['a']);
  });

  it('si ninguna pestaña recordada existe, abre las vivas; si se cerraron todas, respeta que no haya ninguna', () => {
    const gone = new SessionsStore();
    gone.restore(['x'], 'x');
    gone.set([summary('a')]);
    expect(gone.openTabs).toEqual(['a']);
    expect(gone.activeId).toBe('a');

    const closed = new SessionsStore();
    closed.restore([], null);
    closed.set([summary('a')]);
    expect(closed.openTabs).toEqual([]);
    expect(closed.activeId).toBe('a');
  });

  it('una lista vacía no consume lo recordado', () => {
    const s = new SessionsStore();
    s.restore(['b'], 'b');
    s.set([]);
    expect(s.hydrated).toBe(false);
    s.set([summary('a'), summary('b')]);
    expect(s.openTabs).toEqual(['b']);
    expect(s.activeId).toBe('b');
  });
});

describe('hydrateUi', () => {
  const initial = { view: settings.view, sideOpen: settings.sideOpen, treeOpen: settings.treeOpen };
  beforeEach(() => {
    settings.view = initial.view;
    settings.sideOpen = initial.sideOpen;
    settings.treeOpen = initial.treeOpen;
  });
  afterEach(() => vi.restoreAllMocks());

  it('aplica vista y paneles, y un ?view= explícito manda sobre la vista guardada', () => {
    const storage = new MemoryStorage();
    saveUiState({ view: 'usage', sideOpen: false, treeOpen: false, openTabs: ['a'], activeId: 'a' }, storage);
    const restore = vi.spyOn(sessions, 'restore');

    expect(hydrateUi('?view=docs', { storage })?.view).toBe('usage');
    expect(settings.view).toBe(initial.view);
    expect([settings.sideOpen, settings.treeOpen]).toEqual([false, false]);
    expect(restore).toHaveBeenCalledWith(['a'], 'a');

    hydrateUi('', { storage, parseView: (id) => `${id}!` });
    expect(settings.view).toBe('usage!');
  });

  it('sin estado guardado no toca nada', () => {
    const restore = vi.spyOn(sessions, 'restore');
    expect(hydrateUi('', { storage: new MemoryStorage() })).toBeNull();
    expect(restore).not.toHaveBeenCalled();
    expect(settings.view).toBe(initial.view);
  });
});
