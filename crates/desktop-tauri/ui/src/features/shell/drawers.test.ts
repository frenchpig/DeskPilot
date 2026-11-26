// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsStore } from '../../lib/stores/settings.svelte.ts';
import { closesOnNavigate, DrawerFocus, focusDrawer, isDrawerDismiss, toggleDrawer, visibleDrawer } from './drawers.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

/** Monta botones de apertura y los dos cajones en el documento de pruebas. */
function mount(which: ('tree' | 'side')[] = ['tree', 'side']): void {
  document.body.innerHTML = `
    <button id="b-tree" data-drawer-toggle="tree">árbol</button>
    <button id="b-side" data-drawer-toggle="side">panel</button>
    ${which.map((d) => `<nav data-region="${d}" tabindex="-1"><button id="in-${d}">dentro</button></nav>`).join('')}`;
}

describe('toggleDrawer', () => {
  it('abre el cajón pedido y cierra el abierto al repetir', () => {
    expect(toggleDrawer('', 'tree')).toBe('tree');
    expect(toggleDrawer('tree', 'tree')).toBe('');
  });

  it('abrir uno cierra el otro: nunca quedan los dos', () => {
    expect(toggleDrawer('tree', 'side')).toBe('side');
    expect(toggleDrawer('side', 'tree')).toBe('tree');
  });
});

describe('visibleDrawer', () => {
  it('sin cajones (ventana ancha o modo Mundo) no se abre ninguno', () => {
    expect(visibleDrawer('tree', false, true)).toBe('');
    expect(visibleDrawer('side', false, true)).toBe('');
  });

  it('el lateral no se abre en una vista sin panel; el árbol sí', () => {
    expect(visibleDrawer('side', true, false)).toBe('');
    expect(visibleDrawer('tree', true, false)).toBe('tree');
    expect(visibleDrawer('side', true, true)).toBe('side');
  });
});

describe('closesOnNavigate', () => {
  it('cambiar de vista o sesión con el cajón abierto lo cierra', () => {
    expect(closesOnNavigate({ key: 'chat|a', drawer: 'tree' }, { key: 'chat|b', drawer: 'tree' })).toBe(true);
    expect(closesOnNavigate({ key: 'chat|a', drawer: 'side' }, { key: 'usage|a', drawer: 'side' })).toBe(true);
  });

  it('sin navegación, o sin cajón abierto, no hace nada', () => {
    expect(closesOnNavigate({ key: 'chat|a', drawer: 'tree' }, { key: 'chat|a', drawer: 'tree' })).toBe(false);
    expect(closesOnNavigate({ key: 'chat|a', drawer: '' }, { key: 'chat|b', drawer: '' })).toBe(false);
  });

  it('un cajón abierto en la misma pasada que la navegación se respeta', () => {
    expect(closesOnNavigate({ key: 'usage|a', drawer: '' }, { key: 'chat|a', drawer: 'side' })).toBe(false);
  });
});

describe('isDrawerDismiss', () => {
  const press = (key: string, extra: Partial<KeyboardEvent> = {}) => ({ key, defaultPrevented: false, isComposing: false, ...extra });

  it('solo Esc cierra', () => {
    expect(isDrawerDismiss(press('Escape'), document)).toBe(true);
    expect(isDrawerDismiss(press('Enter'), document)).toBe(false);
  });

  it('no actúa si otro ya gestionó la tecla, si se compone texto o si hay un diálogo abierto', () => {
    expect(isDrawerDismiss(press('Escape', { defaultPrevented: true }), document)).toBe(false);
    expect(isDrawerDismiss(press('Escape', { isComposing: true }), document)).toBe(false);
    document.body.innerHTML = '<dialog open></dialog>';
    expect(isDrawerDismiss(press('Escape'), document)).toBe(false);
  });
});

describe('foco de los cajones', () => {
  it('entra al cajón al abrirse y vuelve al botón al cerrarse', () => {
    mount();
    const focus = new DrawerFocus(document);
    const button = document.getElementById('b-tree')!;
    button.focus();
    focus.sync('tree');
    expect(document.activeElement).toBe(document.querySelector('[data-region="tree"]'));
    document.querySelector('[data-region="tree"]')!.remove();
    expect(document.activeElement).toBe(document.body);
    focus.sync('');
    expect(document.activeElement).toBe(button);
  });

  it('al cambiar de un cajón al otro el foco entra al nuevo y el botón de vuelta es el último pulsado', () => {
    mount();
    const focus = new DrawerFocus(document);
    document.getElementById('b-tree')!.focus();
    focus.sync('tree');
    document.getElementById('b-side')!.focus();
    focus.sync('side');
    expect(document.activeElement).toBe(document.querySelector('[data-region="side"]'));
    document.querySelector('[data-region="side"]')!.remove();
    focus.sync('');
    expect(document.activeElement).toBe(document.getElementById('b-side'));
  });

  it('si el botón de apertura ya no está, vuelve al botón del cajón', () => {
    mount();
    const focus = new DrawerFocus(document);
    const origin = document.createElement('textarea');
    document.body.append(origin);
    origin.focus();
    focus.sync('side');
    origin.remove();
    document.querySelector('[data-region="side"]')!.remove();
    focus.sync('');
    expect(document.activeElement).toBe(document.getElementById('b-side'));
  });

  it('no roba el foco si la persona ya pulsó otra cosa al cerrar', () => {
    mount();
    const focus = new DrawerFocus(document);
    document.getElementById('b-tree')!.focus();
    focus.sync('tree');
    document.getElementById('b-side')!.focus();
    focus.sync('');
    expect(document.activeElement).toBe(document.getElementById('b-side'));
  });

  it('un panel cargado bajo demanda recibe el foco cuando llega', () => {
    mount(['tree']);
    const frames: (() => void)[] = [];
    focusDrawer(document, 'side', (cb) => frames.push(cb));
    expect(frames).toHaveLength(1);
    document.body.insertAdjacentHTML('beforeend', '<aside data-region="side" tabindex="-1"></aside>');
    frames.shift()!();
    expect(document.activeElement).toBe(document.querySelector('[data-region="side"]'));
  });

  it('si el panel nunca llega, deja de reintentar', () => {
    mount(['tree']);
    let scheduled = 0;
    const run = (cb: () => void): void => { scheduled++; cb(); };
    focusDrawer(document, 'side', run);
    expect(scheduled).toBeLessThanOrEqual(30);
  });
});

describe('SettingsStore: cajones', () => {
  it('en ventana estrecha los botones abren cajones, uno a la vez, sin tocar las preferencias de columnas', () => {
    const s = new SettingsStore();
    s.setNarrow(true);
    const [tree, side] = [s.treeOpen, s.sideOpen];
    s.toggleTree();
    expect([s.drawer, s.treeShown, s.sideShown]).toEqual(['tree', true, false]);
    s.toggleSide();
    expect([s.drawer, s.treeShown, s.sideShown]).toEqual(['side', false, true]);
    s.toggleSide();
    expect(s.drawer).toBe('');
    expect([s.treeOpen, s.sideOpen]).toEqual([tree, side]);
  });

  it('en ventana ancha alterna las columnas y no usa cajón', () => {
    const s = new SettingsStore();
    s.toggleTree();
    s.toggleSide();
    expect([s.drawer, s.treeOpen, s.sideOpen]).toEqual(['', false, false]);
    s.openSide();
    expect(s.sideOpen).toBe(true);
  });

  it('openSide abre el cajón lateral en estrecho y ensanchar la ventana lo descarta', () => {
    const s = new SettingsStore();
    s.setNarrow(true);
    s.openSide();
    expect(s.drawer).toBe('side');
    s.setNarrow(false);
    expect(s.drawer).toBe('');
    s.setNarrow(true);
    expect(s.drawer).toBe('');
  });
});
