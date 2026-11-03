// @vitest-environment happy-dom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { palette } from '../../lib/stores/index.ts';
import { prefs } from '../../lib/stores/prefs.svelte.ts';
import AppearanceView from './AppearanceView.svelte';

let view: ReturnType<typeof mount> | null = null;

/** Monta la vista en el documento de pruebas. */
function open(): void {
  view = mount(AppearanceView, { target: document.body });
  flushSync();
}

/** Cierra la vista si sigue montada. */
function close(): void {
  if (view) unmount(view);
  view = null;
}

const saveBar = (): string => document.querySelector('.savebar__text')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

beforeEach(() => {
  localStorage.clear();
  prefs.setSkin('crt');
  prefs.setMotion('full');
  palette.dismiss();
  flushSync();
});

afterEach(() => {
  close();
  document.body.innerHTML = '';
});

describe('AppearanceView: lo guardado', () => {
  it('un cambio de piel hecho desde fuera no cuenta como vista previa sin guardar', () => {
    open();
    expect(saveBar()).toBe('Todo guardado.');
    prefs.setSkin('glass');
    flushSync();
    expect(saveBar()).toBe('Todo guardado.');
    close();
    expect(prefs.skin).toBe('glass');
    expect(palette.toast).toBeNull();
  });

  it('una vista previa hecha en la vista sigue marcada sin guardar', () => {
    open();
    const radio = document.querySelector<HTMLInputElement>('[data-skin-option="glass"] input');
    radio!.checked = true;
    radio!.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(saveBar()).toMatch(/^Sin guardar: .*piel/);
  });

  it('al salir con una vista previa sin guardar se revierte y se avisa', () => {
    open();
    const radio = document.querySelector<HTMLInputElement>('[data-skin-option="glass"] input');
    radio!.checked = true;
    radio!.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    close();
    expect(prefs.skin).toBe('crt');
    expect(palette.toast?.text).toMatch(/^Vista previa descartada: .*piel/);
  });
});
