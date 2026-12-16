// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachDialogTrace, DialogTrace, describeTarget, startDialogTrace } from './dialog-trace.ts';
import { DialogsStore } from './dialogs.svelte.ts';

const env = { win: window, doc: document, skin: () => 'aero' };

function setup() {
  const sent: string[] = [];
  const trace = new DialogTrace(async (lines) => { sent.push(...lines); });
  const dialogs = new DialogsStore();
  const detach = attachDialogTrace(trace, env, dialogs);
  return { sent, trace, dialogs, detach };
}

afterEach(() => { document.body.innerHTML = ''; });

describe('traza de diálogos', () => {
  it('anota el entorno al arrancar y los cambios de la pila con quién los llamó', async () => {
    const { sent, trace, dialogs, detach } = setup();
    dialogs.open('path');
    dialogs.push('github');
    dialogs.pop();
    dialogs.close();
    await trace.flush();
    detach();
    expect(sent[0]).toMatch(/ start skin=aero ua=.* dpr=.* inner=\d+x\d+ /);
    const calls = sent.filter((l) => / dialogs\.\w+ /.test(l)).map((l) => /dialogs\.(\w+)/.exec(l)?.[1]);
    expect(calls).toEqual(['open', 'push', 'pop', 'close']);
    expect(sent.find((l) => l.includes('dialogs.pop'))).toContain('before=stack=[path>github]');
    expect(sent.every((l) => l.startsWith('dlg t='))).toBe(true);
  });

  it('registra clics y Esc con target, trusted y tipo de puntero', async () => {
    const { sent, trace, detach } = setup();
    document.body.innerHTML = '<dialog class="dlg pop" data-dialog="path"><button class="btn">x</button></dialog>';
    document.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await trace.flush();
    detach();
    const click = sent.find((l) => l.includes(' click '));
    expect(click).toContain('target=button.btn');
    expect(click).toMatch(/trusted=\S+ ptr=\S+ btn=0/);
    expect(sent.filter((l) => l.includes('keydown'))).toHaveLength(1);
  });

  it('al deshacer deja de anotar y restaura la pila', async () => {
    const { sent, trace, dialogs, detach } = setup();
    await trace.flush();
    detach();
    const before = sent.length;
    dialogs.open('path');
    document.body.click();
    await trace.flush();
    expect(sent).toHaveLength(before);
    expect(Object.hasOwn(dialogs, 'open')).toBe(false);
  });

  it('describe el destino con clases y nombre del diálogo', () => {
    const el = document.createElement('dialog');
    el.className = 'dlg pop';
    el.dataset.dialog = 'launcher';
    expect(describeTarget(el)).toBe('dialog.dlg.pop[dialog=launcher]');
  });

  it('un fallo de envío no rompe la interfaz', async () => {
    const trace = new DialogTrace(async () => { throw new Error('sin núcleo'); });
    trace.note('x');
    await expect(trace.flush()).resolves.toBeUndefined();
  });

  it('sin marcador no se engancha nada; con marcador sí', async () => {
    const dialogs = new DialogsStore();
    const off = { call: vi.fn(async () => false) };
    expect(await startDialogTrace(off as never, env, dialogs)).toBeNull();
    expect(Object.hasOwn(dialogs, 'open')).toBe(false);
    const unsupported = { call: vi.fn(async () => { throw new Error('unsupported'); }) };
    expect(await startDialogTrace(unsupported as never, env, dialogs)).toBeNull();
    const on = { call: vi.fn(async (cmd: string) => cmd === 'diag_dialogs_enabled') };
    const detach = await startDialogTrace(on as never, env, dialogs);
    expect(Object.hasOwn(dialogs, 'open')).toBe(true);
    detach?.();
  });
});
