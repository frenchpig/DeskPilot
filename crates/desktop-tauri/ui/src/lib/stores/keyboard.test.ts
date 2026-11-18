// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { commands as chatCommands, lastAssistantText, scrollPage } from '../../features/chat/commands.ts';
import { dialogs } from '../../features/shell/dialogs.svelte.ts';
import { MockIpc } from '../ipc/mock.ts';
import { CMD_NAMES, DEFAULT_KEYS } from '../keys/config.ts';
import { KeySpec } from '../keys/spec.ts';
import { chat, library, palette, prefs, rt, sessions, settings, startRuntime } from './index.ts';
import { startKeyboard, runCommand } from './keyboard.ts';
import { goToView } from './nav.ts';
import { collectCommands } from '../keys/registry.ts';

describe('runtime', () => {
  it('rt() falla antes de iniciar y startRuntime conecta los stores', async () => {
    expect(() => rt()).toThrow(/aún no se inició/);
    await startRuntime(new MockIpc({ stream: 'off', history: 20 }));
    expect(rt().ipc.kind).toBe('mock');
    expect(sessions.list.length).toBe(8);
    expect(settings.keymap.label('quit')).toBe('F10');
    await rt().sync.show('s1');
  });
});

/** Objetivo de eventos mínimo que captura el listener de `keydown`. */
function fakeTarget() {
  let listener: ((e: Event) => void) | null = null;
  return {
    addEventListener: (_t: string, l: EventListenerOrEventListenerObject) => { listener = l as (e: Event) => void; },
    removeEventListener: () => { listener = null; },
    press(key: string, init: Partial<KeyboardEventInit> & { code?: string } = {}) {
      const e = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
      listener?.(e);
      return e;
    },
  };
}

/** Evento de teclado que produce el navegador para un atajo del config. */
function eventFor(spec: string): { key: string; init: KeyboardEventInit & { code?: string } } {
  const k = KeySpec.parse(spec);
  const names: Record<string, string> = { esc: 'Escape', pageup: 'PageUp', pagedown: 'PageDown', enter: 'Enter', backtab: 'Tab' };
  const key = /^f\d+$/.test(k.code) ? k.code.toUpperCase() : (names[k.code] ?? k.code);
  return {
    key,
    init: { ctrlKey: !!(k.mods & 1), altKey: !!(k.mods & 2), shiftKey: !!(k.mods & 4) || k.code === 'backtab', code: k.code.length === 1 ? `Key${k.code.toUpperCase()}` : undefined },
  };
}

describe('teclado global', () => {
  let stop = () => undefined as void;
  beforeAll(async () => {
    await startRuntime(new MockIpc({ stream: 'off', history: 20 }));
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it('cada atajo por defecto ejecuta su comando y cancela la acción del navegador', () => {
    const target = fakeTarget();
    stop = startKeyboard(target);
    const executed = new Set<string>();
    for (const name of CMD_NAMES) {
      const { key, init } = eventFor(DEFAULT_KEYS[name]);
      const e = target.press(key, init);
      expect(e.defaultPrevented, `${name}: ${DEFAULT_KEYS[name]}`).toBe(true);
      expect(document.documentElement.dataset.lastCmd, name).toBe(name);
      executed.add(name);
    }
    expect(executed.size).toBe(33);
  });

  it('Alt+1..9 va a la pestaña y deja constancia', () => {
    const target = fakeTarget();
    stop = startKeyboard(target);
    const e = target.press('2', { altKey: true, code: 'Digit2' });
    expect(e.defaultPrevented).toBe(true);
    expect(palette.lastCommand).toBe('goto_tab_2');
    expect(sessions.activeId).toBe(sessions.openTabs[1]);
  });

  it('los atajos reservados del navegador se cancelan aunque no haya comando', () => {
    const target = fakeTarget();
    stop = startKeyboard(target, []);
    for (const [key, init] of [['F1', {}], ['F5', {}], ['F7', {}], ['F12', {}], ['f', { ctrlKey: true, code: 'KeyF' }], ['r', { ctrlKey: true, code: 'KeyR' }], ['w', { ctrlKey: true, code: 'KeyW' }]] as const) {
      expect(target.press(key, init).defaultPrevented, `${key}`).toBe(true);
    }
    expect(target.press('a').defaultPrevented).toBe(false);
  });

  it('con la paleta abierta no ejecuta comandos', () => {
    const target = fakeTarget();
    stop = startKeyboard(target);
    palette.open = true;
    palette.lastCommand = null;
    expect(target.press('F2').defaultPrevented).toBe(false);
    expect(palette.lastCommand).toBeNull();
    palette.open = false;
  });

  it('un atajo sin comando registrado se consume sin ejecutar nada', () => {
    const target = fakeTarget();
    stop = startKeyboard(target, []);
    expect(target.press('F2').defaultPrevented).toBe(true);
  });

  it('runCommand registra el comando y respeta el false', () => {
    const run = vi.fn(() => false as const);
    expect(runCommand({ id: 'x', title: 'x', group: 'g', run })).toBe(false);
    expect(palette.lastCommand).toBe('x');
    expect(runCommand({ id: 'y', title: 'y', group: 'g', run: () => undefined }, 'etiqueta')).toBeUndefined();
    expect(document.documentElement.dataset.lastCmd).toBe('etiqueta');
  });
});

describe('comandos de las features', () => {
  const find = (id: string) => collectCommands().find((c) => c.id === id)!;

  it('pestañas: siguiente, anterior, cerrar y proyectos', () => {
    sessions.open('s1');
    find('tab.next').run();
    expect(sessions.activeId).not.toBe('s1');
    find('tab.prev').run();
    expect(sessions.activeId).toBe('s1');
    find('project.next').run();
    find('project.prev').run();
    // Ctrl+W no cierra a ciegas: pregunta si se oculta la pestaña o se finaliza la sesión.
    const n = sessions.openTabs.length;
    find('tab.close').run();
    expect(dialogs.current).toMatchObject({ id: 'close', props: { session: 's1' } });
    expect(sessions.openTabs.length).toBe(n);
    dialogs.close();
    sessions.activeId = null;
    expect(find('tab.close').run()).toBe(false);
    sessions.open('s1');
  });

  it('árbol y panel lateral alternan', () => {
    const tree = settings.treeOpen;
    find('tree.toggle').run();
    expect(settings.treeOpen).toBe(!tree);
    find('tree.toggle').run();
    const side = settings.sideOpen;
    find('side.toggle').run();
    expect(settings.sideOpen).toBe(!side);
    find('side.toggle').run();
  });

  it('nueva sesión abre el lanzador del proyecto activo; sin ninguna, el selector de proyectos', () => {
    find('tab.new').run();
    expect(dialogs.current).toMatchObject({ id: 'launcher', props: { project: { path: sessions.active?.cwd } } });
    dialogs.close();
    const saved = sessions.list;
    sessions.list = [];
    sessions.activeId = null;
    find('tab.new').run();
    expect(dialogs.current?.id).toBe('projects');
    dialogs.close();
    sessions.list = saved;
    sessions.open('s1');
  });

  it('vistas, biblioteca y apariencia', async () => {
    await goToView('usage');
    expect(settings.view).toBe('usage');
    await goToView('usage');
    find('library.docs').run();
    await vi.waitFor(() => expect(settings.view).toBe('docs'));
    expect(library.openKind).toBe('docs');
    find('library.plans').run();
    expect(library.openKind).toBe('plans');
    find('settings.open').run();
    await vi.waitFor(() => expect(settings.view).toBe('appearance'));
    find('view.chat').run();
    await vi.waitFor(() => expect(settings.view).toBe('chat'));
    const skin = prefs.skin;
    find('skin.next').run();
    expect(prefs.skin).not.toBe(skin);
    find('skin.tui').run();
    expect(prefs.skin).toBe('tui');
    find('motion.none').run();
    expect(prefs.motion).toBe('none');
    find('motion.full').run();
  });

  it('chat: acciones por IPC, avisos de lo que llega en otras fases y copiar', async () => {
    const ipc = rt().ipc as MockIpc;
    ipc.calls.length = 0;
    for (const id of ['chat.interrupt', 'chat.allow', 'chat.deny', 'chat.mode', 'chat.restart', 'chat.compact']) find(id).run();
    await vi.waitFor(() => expect(ipc.calls.filter((c) => c.cmd === 'session_command').length).toBeGreaterThanOrEqual(4));
    find('chat.model').run();
    expect(palette.notice).toMatch(/catálogo de modelos/);
    expect(chatCommands().length).toBe(16);
    find('team.send').run();
    expect(palette.notice).toMatch(/Enviar al equipo/);
    find('app.quit').run();
    expect(dialogs.current?.id).toBe('quit');
    dialogs.close();
  });

  it('copiar la última respuesta: sin respuestas, con portapapeles y con fallo', async () => {
    const saved = chat.slice('s1');
    expect(lastAssistantText()).not.toBeNull();
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    find('chat.copy').run();
    await vi.waitFor(() => expect(palette.notice).toBe('Última respuesta copiada.'));
    expect(write).toHaveBeenCalled();
    write.mockRejectedValueOnce(new Error('x'));
    find('chat.copy').run();
    await vi.waitFor(() => expect(palette.notice).toMatch(/No se pudo copiar/));
    chat.drop('s1');
    expect(lastAssistantText()).toBeNull();
    find('chat.copy').run();
    await vi.waitFor(() => expect(palette.notice).toMatch(/Todavía no hay/));
    expect(saved.entries.length).toBeGreaterThan(0);
    await rt().sync.show('s1');
  });

  it('desplazamiento por página en el chat y el panel', () => {
    const el = document.createElement('div');
    el.className = 'vlist';
    const scrollBy = vi.fn();
    el.scrollBy = scrollBy;
    Object.defineProperty(el, 'clientHeight', { value: 400 });
    document.body.append(el);
    scrollPage('.vlist', 1);
    expect(scrollBy).toHaveBeenCalledWith({ top: 340 });
    find('chat.up').run();
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -340 });
    scrollPage('.no-existe', 1);
    el.remove();
  });

  it('reiniciar la demo solo existe con el servidor simulado', () => {
    const before = (rt().ipc as MockIpc).calls.length;
    expect(find('demo.reset').run()).toBeUndefined();
    expect(palette.notice).toMatch(/reiniciada/);
    expect(before).toBeGreaterThan(0);
  });
});
