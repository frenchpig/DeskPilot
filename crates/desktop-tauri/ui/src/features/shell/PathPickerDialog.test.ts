// @vitest-environment happy-dom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { call, connection } = vi.hoisted(() => ({ call: vi.fn(), connection: { status: { transport: 'native' } } }));
vi.mock('../../lib/stores/index.ts', () => ({ rt: () => ({ ipc: { call } }), connection }));

import { dialogs } from './dialogs.svelte.ts';
import PathPickerDialog from './PathPickerDialog.svelte';

/** Respuesta de `fs_dirs` del servicio nativo de Windows. */
const WINDOWS_LISTING = { path: 'C:\\Users\\auspo', parent: 'C:\\Users', dirs: ['Desktop', 'Documents', 'Mis proyectos'] };

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  flushSync();
};

describe('PathPickerDialog en Windows nativo', () => {
  let target: HTMLElement;
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
    target = document.body.appendChild(document.createElement('div'));
    dialogs.open('path');
    call.mockReset();
  });
  afterEach(() => { target.remove(); dialogs.close(); });

  it('lista las carpetas de ~/ y no se cierra solo', async () => {
    call.mockResolvedValue(WINDOWS_LISTING);
    const component = mount(PathPickerDialog, { target });
    await settle();
    expect(call).toHaveBeenCalledWith('fs_dirs', { path: '~/' });
    expect(dialogs.is('path')).toBe(true);
    expect(target.textContent).toContain('Mis proyectos');
    unmount(component);
  });

  it('añade una ruta de Windows tal cual, sin convertirla con wslpath', async () => {
    call.mockImplementation(async (method: string) => (method === 'fs_dirs' ? WINDOWS_LISTING : { revision: 'r', projects: [] }));
    const component = mount(PathPickerDialog, { target });
    await settle();
    const input = target.querySelector<HTMLInputElement>('.pk__input')!;
    input.value = 'C:\\Users\\auspo\\Mis proyectos';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(call.mock.calls.map(([method]) => method)).not.toContain('bridge_wslpath');
    unmount(component);
  });

  it('muestra el error del servicio sin cerrar el diálogo', async () => {
    call.mockRejectedValue({ code: 'not_found', message: 'carpeta no disponible' });
    const component = mount(PathPickerDialog, { target });
    await settle();
    expect(dialogs.is('path')).toBe(true);
    expect(target.querySelector('.pk__error')?.textContent).toContain('carpeta no disponible');
    unmount(component);
  });
});
