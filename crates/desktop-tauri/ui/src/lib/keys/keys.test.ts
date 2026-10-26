/** Tests espejo de `src/keys.rs:267-332`, más el adaptador de eventos y el despachador del navegador. */
import { describe, expect, it, vi } from 'vitest';
import { CMD_NAMES, DEFAULT_KEYS, type CmdName } from './config.ts';
import { BROWSER_RESERVED, handleKeyDown, installKeymap, type KeyboardEventLike } from './dispatch.ts';
import { fromKeyboardEvent } from './event.ts';
import { Keymap } from './keymap.ts';
import { collectCommands, filterCommands, type Command } from './registry.ts';
import { KeySpec, MOD_ALT, MOD_CONTROL, MOD_SHIFT, type KeyEventLike } from './spec.ts';

const press = (code: string, mods = 0): KeyEventLike => ({ code, mods });

describe('KeySpec (keys.rs: parsea_combinaciones_y_rechaza_las_que_tapan_el_tecleo)', () => {
  it('parsea y etiqueta', () => {
    expect(KeySpec.parse('Ctrl+W').label()).toBe('Ctrl+W');
    expect(KeySpec.parse('alt+pageup').label()).toBe('Alt+PgUp');
    expect(KeySpec.parse('f2').label()).toBe('F2');
    expect(KeySpec.parse('pageup').label()).toBe('PgUp');
    expect(KeySpec.parse('ctrl+shift+enter').label()).toBe('Ctrl+Shift+Enter');
    expect(KeySpec.parse('ctrl+space').label()).toBe('Ctrl+Espacio');
    expect(KeySpec.parse('alt+left').label()).toBe('Alt+←');
    expect(KeySpec.parse('ctrl+pgdn').label()).toBe('Ctrl+PgDn');
    expect(KeySpec.parse('alt+del').label()).toBe('Alt+Delete');
  });

  it('rechaza las que taparían el tecleo y las inválidas', () => {
    expect(() => KeySpec.parse('a')).toThrow(/taparía el tecleo/);
    expect(() => KeySpec.parse('enter')).toThrow();
    expect(() => KeySpec.parse('ctrl+')).toThrow(/tecla desconocida/);
    expect(() => KeySpec.parse('f13')).toThrow(/tecla desconocida/);
    expect(() => KeySpec.parse('f0')).toThrow();
    expect(() => KeySpec.parse('hyper+x')).toThrow(/modificador desconocido 'hyper'/);
    expect(() => KeySpec.parse('')).toThrow();
    expect(() => KeySpec.parse('f300')).toThrow();
    expect(() => KeySpec.parse('ctrl+foo')).toThrow(/tecla desconocida 'foo'/);
    expect(() => KeySpec.parse('pageup')).not.toThrow();
    expect(() => KeySpec.parse('f')).toThrow(/taparía/);
  });

  it('acepta alias de modificadores y teclas', () => {
    expect(KeySpec.parse('control+escape').label()).toBe('Ctrl+Esc');
    expect(KeySpec.parse('meta+pgup').label()).toBe('Alt+PgUp');
    expect(KeySpec.parse('ctrl+tab').label()).toBe('Ctrl+Tab');
    expect(KeySpec.parse('alt+home').label()).toBe('Alt+Home');
    expect(KeySpec.parse('alt+insert').label()).toBe('Alt+Insert');
    expect(KeySpec.parse('alt+end').label()).toBe('Alt+End');
    expect(KeySpec.parse('alt+backspace').label()).toBe('Alt+Backspace');
    expect(KeySpec.parse('alt+up').label()).toBe('Alt+↑');
    expect(KeySpec.parse('alt+down').label()).toBe('Alt+↓');
    expect(KeySpec.parse('alt+right').label()).toBe('Alt+→');
  });

  it('coincide ignorando mayúsculas y shift (keys.rs: coincide_ignorando_mayusculas_y_shift)', () => {
    const spec = KeySpec.parse('ctrl+w');
    expect(spec.matches(press('w', MOD_CONTROL))).toBe(true);
    expect(spec.matches(press('W', MOD_CONTROL | MOD_SHIFT))).toBe(true);
    expect(spec.matches(press('w'))).toBe(false);
    expect(spec.matches(press('w', MOD_CONTROL | MOD_ALT))).toBe(false);
  });

  it('shift+tab coincide con backtab (keys.rs: shift_tab_coincide_con_backtab)', () => {
    const spec = KeySpec.parse('shift+tab');
    expect(spec.label()).toBe('Shift+Tab');
    expect(spec.matches(press('backtab', MOD_SHIFT))).toBe(true);
    expect(spec.matches(press('backtab'))).toBe(true);
    expect(spec.matches(press('tab'))).toBe(false);
  });

  it('equals compara tecla y modificadores', () => {
    expect(KeySpec.parse('ctrl+w').equals(KeySpec.parse('CTRL+W'))).toBe(true);
    expect(KeySpec.parse('ctrl+w').equals(KeySpec.parse('alt+w'))).toBe(false);
  });
});

describe('Keymap por defecto', () => {
  const map = Keymap.defaults();

  it('los valores por defecto cubren todos los comandos (33) y el modificador de pestañas', () => {
    expect(CMD_NAMES).toHaveLength(33);
    expect(Object.keys(DEFAULT_KEYS).sort()).toEqual([...CMD_NAMES, 'goto_tab_modifier'].sort());
  });

  it('con shift asignado gana el atajo exacto (keys.rs: con_shift_asignado_gana_el_atajo_exacto)', () => {
    expect(map.cmd(press('f5'))).toBe('prev_tab');
    expect(map.cmd(press('f5', MOD_SHIFT))).toBe('prev_project');
    expect(map.cmd(press('f6', MOD_SHIFT))).toBe('next_project');
    expect(map.cmd(press('p', MOD_ALT))).toBe('toggle_tree');
    expect(map.cmd(press('f2', MOD_SHIFT))).toBe('team_menu');
  });

  it('evita los atajos de Zellij (keys.rs: el_mapa_por_defecto_evita_los_atajos_de_zellij)', () => {
    const zellij: [string, number][] = [
      ['p', MOD_CONTROL], ['t', MOD_CONTROL], ['n', MOD_CONTROL], ['h', MOD_CONTROL], ['s', MOD_CONTROL], ['o', MOD_CONTROL],
      ['g', MOD_CONTROL], ['q', MOD_CONTROL], ['n', MOD_ALT], ['f', MOD_ALT], ['i', MOD_ALT], ['o', MOD_ALT], ['h', MOD_ALT],
      ['j', MOD_ALT], ['k', MOD_ALT], ['l', MOD_ALT], ['[', MOD_ALT], [']', MOD_ALT], ['+', MOD_ALT], ['-', MOD_ALT], ['=', MOD_ALT],
    ];
    for (const [c, m] of zellij) expect(map.cmd(press(c, m)), `${m}+${c} es de Zellij`).toBeNull();
    for (const code of ['left', 'right', 'up', 'down']) expect(map.cmd(press(code, MOD_ALT)), 'Alt+flecha es de Zellij').toBeNull();
  });

  it('comandos por defecto y pestañas por número (keys.rs: comandos_por_defecto_y_pestanas_por_numero)', () => {
    expect(map.cmd(press('f2'))).toBe('new_session');
    expect(map.cmd(press('w', MOD_CONTROL))).toBe('close_tab');
    expect(map.cmd(press('pageup', MOD_ALT))).toBe('panel_up');
    expect(map.cmd(press('pageup'))).toBe('chat_up');
    expect(map.gotoTab(press('3', MOD_ALT))).toBe(2);
    expect(map.gotoTab(press('3'))).toBeNull();
    expect(map.gotoTab(press('0', MOD_ALT))).toBeNull();
    expect(map.gotoLabel()).toBe('Alt+1..9');
    expect(map.label('quit')).toBe('F10');
    expect(map.label('nope' as CmdName)).toBe('');
  });

  it('cada comando por defecto se resuelve con su propia combinación', () => {
    for (const name of CMD_NAMES) {
      const spec = KeySpec.parse(DEFAULT_KEYS[name]);
      const ev = { code: spec.code, mods: spec.mods };
      expect(map.cmd(ev), name).toBe(name);
    }
  });

  it('rechaza atajos repetidos o inválidos con el nombre del campo (keys.rs: rechaza_atajos_repetidos_o_invalidos_con_el_nombre_del_campo)', () => {
    expect(() => Keymap.fromCfg({ ...DEFAULT_KEYS, quit: 'f2' })).toThrow(/keys\.quit.*keys\.new_session/);
    expect(() => Keymap.fromCfg({ ...DEFAULT_KEYS, close_tab: 'x' })).toThrow(/^keys\.close_tab/);
    expect(() => Keymap.fromCfg({ ...DEFAULT_KEYS, goto_tab_modifier: 'hyper' })).toThrow(/^keys\.goto_tab_modifier/);
  });

  it('un modificador de pestañas distinto cambia gotoTab', () => {
    const custom = Keymap.fromCfg({ ...DEFAULT_KEYS, goto_tab_modifier: 'ctrl' });
    expect(custom.gotoTab(press('2', MOD_CONTROL))).toBe(1);
    expect(custom.gotoTab(press('2', MOD_ALT))).toBeNull();
    expect(custom.gotoLabel()).toBe('Ctrl+1..9');
  });
});

describe('fromKeyboardEvent', () => {
  const ev = (key: string, extra: Partial<{ code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) =>
    fromKeyboardEvent({ key, ctrlKey: false, altKey: false, shiftKey: false, ...extra });

  it('traduce teclas con nombre y de función', () => {
    expect(ev('Enter')).toEqual({ code: 'enter', mods: 0 });
    expect(ev('Escape')).toEqual({ code: 'esc', mods: 0 });
    expect(ev('PageUp', { altKey: true })).toEqual({ code: 'pageup', mods: MOD_ALT });
    expect(ev('ArrowLeft')).toEqual({ code: 'left', mods: 0 });
    expect(ev('F5', { shiftKey: true })).toEqual({ code: 'f5', mods: MOD_SHIFT });
    expect(ev('F12')).toEqual({ code: 'f12', mods: 0 });
    expect(ev(' ')).toEqual({ code: ' ', mods: 0 });
  });

  it('Shift+Tab es backtab y Tab es tab', () => {
    expect(ev('Tab', { shiftKey: true })).toEqual({ code: 'backtab', mods: MOD_SHIFT });
    expect(ev('Tab')).toEqual({ code: 'tab', mods: 0 });
  });

  it('con Ctrl o Alt el carácter sale de code (macOS convierte Alt+letra)', () => {
    expect(ev('å', { altKey: true, code: 'KeyA' })).toEqual({ code: 'a', mods: MOD_ALT });
    expect(ev('¡', { altKey: true, code: 'Digit1' })).toEqual({ code: '1', mods: MOD_ALT });
    expect(ev('W', { ctrlKey: true, shiftKey: true, code: 'KeyW' })).toEqual({ code: 'w', mods: MOD_CONTROL | MOD_SHIFT });
    expect(ev('Z', { ctrlKey: true })).toEqual({ code: 'z', mods: MOD_CONTROL });
    expect(ev('ñ', { altKey: true, code: 'Semicolon' })).toEqual({ code: 'ñ', mods: MOD_ALT });
  });

  it('ignora modificadores solos, IME y teclas multi carácter desconocidas', () => {
    for (const k of ['Control', 'Shift', 'Alt', 'Meta', 'Dead', 'Process', 'Unidentified']) expect(ev(k)).toBeNull();
    expect(ev('MediaPlayPause')).toBeNull();
  });
});

function fakeEvent(init: Partial<KeyboardEventLike> & { key: string }): KeyboardEventLike & { prevented: boolean; stopped: boolean } {
  const e = {
    ctrlKey: false, altKey: false, shiftKey: false, prevented: false, stopped: false,
    preventDefault() { e.prevented = true; },
    stopPropagation() { e.stopped = true; },
    ...init,
  };
  return e;
}

describe('handleKeyDown', () => {
  const keymap = Keymap.defaults();
  const base = () => ({ keymap: () => keymap, onCommand: vi.fn(), onGoto: vi.fn() });

  it('ejecuta el comando y consume la tecla', () => {
    const o = base();
    const e = fakeEvent({ key: 'F2' });
    expect(handleKeyDown(e, o)).toBe(true);
    expect(o.onCommand).toHaveBeenCalledWith('new_session');
    expect(e.prevented && e.stopped).toBe(true);
  });

  it('Alt+dígito va a la pestaña', () => {
    const o = base();
    expect(handleKeyDown(fakeEvent({ key: '3', code: 'Digit3', altKey: true }), o)).toBe(true);
    expect(o.onGoto).toHaveBeenCalledWith(2);
  });

  it('cancela los atajos reservados del navegador aunque estén reasignados', () => {
    const remapped = Keymap.fromCfg({ ...DEFAULT_KEYS, docs: 'alt+h', model: 'alt+q', swarm: 'alt+z', prev_tab: 'alt+u' });
    const o = { ...base(), keymap: () => remapped };
    for (const key of ['F1', 'F7', 'F12', 'F5']) {
      const e = fakeEvent({ key });
      expect(handleKeyDown(e, o), key).toBe(true);
      expect(e.prevented, key).toBe(true);
    }
    expect(o.onCommand).not.toHaveBeenCalled();
    for (const k of ['f', 'r']) {
      const e = fakeEvent({ key: k, code: `Key${k.toUpperCase()}`, ctrlKey: true });
      handleKeyDown(e, base());
      expect(e.prevented, `Ctrl+${k}`).toBe(true);
    }
    expect(BROWSER_RESERVED).toHaveLength(7);
  });

  it('no toca el tecleo normal ni la composición IME', () => {
    const o = base();
    const typing = fakeEvent({ key: 'a' });
    expect(handleKeyDown(typing, o)).toBe(false);
    expect(typing.prevented).toBe(false);
    expect(handleKeyDown(fakeEvent({ key: 'F2', isComposing: true }), o)).toBe(false);
    expect(handleKeyDown(fakeEvent({ key: 'Shift' }), o)).toBe(false);
    expect(o.onCommand).not.toHaveBeenCalled();
  });

  it('suspendido solo consume los reservados', () => {
    const o = { ...base(), suspended: () => true };
    expect(handleKeyDown(fakeEvent({ key: 'F2' }), o)).toBe(false);
    expect(handleKeyDown(fakeEvent({ key: 'F5' }), o)).toBe(true);
    expect(o.onCommand).not.toHaveBeenCalled();
  });

  it('installKeymap engancha y desengancha el listener', () => {
    const listeners = new Map<string, (e: Event) => void>();
    const target = {
      addEventListener: (t: string, l: EventListenerOrEventListenerObject) => void listeners.set(t, l as (e: Event) => void),
      removeEventListener: (t: string) => void listeners.delete(t),
    };
    const o = base();
    const off = installKeymap(target, o);
    listeners.get('keydown')?.(fakeEvent({ key: 'F10' }) as unknown as Event);
    expect(o.onCommand).toHaveBeenCalledWith('quit');
    off();
    expect(listeners.size).toBe(0);
  });
});

describe('registro de comandos', () => {
  const cmd = (id: string, key?: CmdName): Command => ({ id, title: `Título ${id}`, group: 'Grupo', key, run: () => undefined });

  it('reúne los comandos de las features descubiertas por glob', () => {
    const all = collectCommands();
    expect(all.length).toBeGreaterThan(20);
    const bound = new Set(all.flatMap((c) => (c.key ? [c.key] : [])));
    for (const name of CMD_NAMES) expect(bound.has(name), `falta el comando para ${name}`).toBe(true);
  });

  it('detecta ids y atajos duplicados y tolera módulos sin comandos', () => {
    const mod = (...c: Command[]) => ({ commands: () => c });
    expect(() => collectCommands({ '/a': mod(cmd('x')), '/b': mod(cmd('x')) })).toThrow(/duplicado: x/);
    expect(() => collectCommands({ '/a': mod(cmd('x', 'quit')), '/b': mod(cmd('y', 'quit')) })).toThrow(/quit/);
    expect(collectCommands({ '/a': {}, '/b': mod(cmd('z')) })).toHaveLength(1);
  });

  it('filtra sin distinguir tildes ni mayúsculas', () => {
    const list = [cmd('a'), { ...cmd('b'), title: 'Sesión nueva' }];
    expect(filterCommands(list, 'SESION').map((c) => c.id)).toEqual(['b']);
    expect(filterCommands(list, '')).toHaveLength(2);
    expect(filterCommands(list, 'zzz')).toEqual([]);
  });
});
