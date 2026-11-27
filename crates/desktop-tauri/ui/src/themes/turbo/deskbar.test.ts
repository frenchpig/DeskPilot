// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { clockText, mountDeskbar, resolveMenus, type DeskCommand, type DeskbarDeps } from './deskbar.ts';
import { FKEYS, MENUS, keyLabel, splitHot, stopwatch } from './menus.ts';

function makeCtx(motion: MotionLevel = 'none') {
  const subs = new Set<() => void>();
  const ctx: EffectContext = {
    root: document.documentElement,
    motion: () => motion,
    active: () => true,
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  return { ctx, subs };
}

function makeDeps(ids: string[], run = vi.fn()): DeskbarDeps {
  const commands: DeskCommand[] = ids.map((id) => ({ id, title: `Título ${id}`, key: id === 'tab.new' ? 'new_session' : undefined, run }));
  return { commands: () => commands, keyOf: (c) => (c.key ? 'f2' : undefined) };
}

const PAGE = '<div class="shell"><main>x</main><footer class="sbar" data-region="status"><span>estado</span></footer></div>';

afterEach(() => {
  document.body.innerHTML = '';
  delete document.documentElement.dataset.mood;
});

describe('datos de los menús', () => {
  it('da forma legible a los atajos del config', () => {
    expect(keyLabel('f2')).toBe('F2');
    expect(keyLabel('ctrl+w')).toBe('Ctrl+W');
    expect(keyLabel('alt+pageup')).toBe('Alt+PgUp');
    expect(keyLabel(undefined)).toBe('');
  });

  it('el cronómetro es m:ss y no baja de cero', () => {
    expect(stopwatch(192_000)).toBe('3:12');
    expect(stopwatch(5_000)).toBe('0:05');
    expect(stopwatch(-50)).toBe('0:00');
  });

  it('resalta la letra de acceso o nada si no hay', () => {
    expect(splitHot('Ejecutar', 2)).toEqual(['Ej', 'e', 'cutar']);
    expect(splitHot('≡', -1)).toEqual(['≡', '', '']);
    expect(splitHot('Ayuda', 9)).toEqual(['Ayuda', '', '']);
  });

  it('cada tecla F apunta a un comando y no hay teclas repetidas', () => {
    expect(new Set(FKEYS.map((f) => f.key)).size).toBe(FKEYS.length);
    expect(FKEYS.every((f) => f.command.length > 0)).toBe(true);
  });

  it('la hora lleva segundos solo con movimiento completo', () => {
    const at = new Date(2026, 10, 24, 15, 56, 5);
    expect(clockText(at, 'full')).toMatch(/:05/);
    expect(clockText(at, 'none')).not.toMatch(/:05/);
  });
});

describe('barra de menú y de teclas F', () => {
  it('resolveMenus omite ids desconocidos y los menús que quedan vacíos', () => {
    const resolved = resolveMenus(makeDeps(['tab.new', 'chat.copy']).commands());
    expect(resolved.map((r) => r.menu.id)).toEqual(['archivo', 'editar']);
    expect(resolved[0].items.map((c) => c.id)).toEqual(['tab.new']);
    expect(MENUS.length).toBeGreaterThan(resolved.length);
  });

  it('monta el menú en .shell y las teclas en la barra de estado, y lo retira todo', () => {
    document.body.innerHTML = PAGE;
    const { ctx, subs } = makeCtx();
    const off = mountDeskbar(ctx, makeDeps(['tab.new', 'library.docs', 'chat.copy']));
    const shell = document.querySelector<HTMLElement>('.shell')!;
    const bar = document.querySelector<HTMLElement>('.sbar')!;
    expect(shell.firstElementChild?.className).toBe('fx-tb-menu');
    expect(shell.dataset.fxMenu).toBe('true');
    expect(bar.firstElementChild?.className).toBe('fx-tb-fkeys');
    expect([...bar.querySelectorAll('.fx-tb-fk')].map((b) => b.getAttribute('data-fk'))).toEqual(['F1', 'F2']);
    expect(bar.querySelector('.fx-tb-chip')?.textContent).toMatch(/^LISTO 0:0\d$/);
    expect(subs.size).toBe(1);
    off();
    expect(document.querySelector('.fx-tb-menu')).toBeNull();
    expect(document.querySelector('.fx-tb-fkeys')).toBeNull();
    expect(shell.dataset.fxMenu).toBeUndefined();
    expect(subs.size).toBe(0);
  });

  it('un clic en una tecla F ejecuta su comando', () => {
    document.body.innerHTML = PAGE;
    const run = vi.fn();
    const off = mountDeskbar(makeCtx().ctx, makeDeps(['tab.new'], run));
    document.querySelector<HTMLButtonElement>('.fx-tb-fk[data-fk="F2"]')!.click();
    expect(run).toHaveBeenCalledTimes(1);
    off();
  });

  it('el desplegable abre con el clic, muestra el atajo, ejecuta y se cierra; Esc también cierra', () => {
    document.body.innerHTML = PAGE;
    const run = vi.fn();
    const off = mountDeskbar(makeCtx().ctx, makeDeps(['tab.new'], run));
    const button = document.querySelector<HTMLButtonElement>('[data-mb="archivo"]')!;
    const drop = document.querySelector<HTMLElement>('.fx-tb-drop')!;
    expect(drop.hidden).toBe(true);
    button.click();
    expect(drop.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(drop.querySelector('.fx-tb-mi__k')?.textContent).toBe('F2');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(drop.hidden).toBe(true);
    button.click();
    drop.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(drop.hidden).toBe(true);
    off();
  });

  it('el chip sigue el estado de ánimo de la raíz', async () => {
    document.body.innerHTML = PAGE;
    const off = mountDeskbar(makeCtx().ctx, makeDeps(['tab.new']));
    document.documentElement.dataset.mood = 'running';
    await new Promise((r) => setTimeout(r, 0));
    const chip = document.querySelector<HTMLElement>('.fx-tb-chip')!;
    expect(chip.dataset.mood).toBe('running');
    expect(chip.textContent).toMatch(/^TRABAJANDO/);
    off();
  });

  it('si la interfaz aún no existe, espera a que se pinte', async () => {
    const off = mountDeskbar(makeCtx().ctx, makeDeps(['tab.new']));
    expect(document.querySelector('.fx-tb-menu')).toBeNull();
    document.body.innerHTML = PAGE;
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('.fx-tb-menu')).not.toBeNull();
    off();
    expect(document.querySelector('.fx-tb-menu')).toBeNull();
  });
});
