// @vitest-environment happy-dom
/** Aviso del relevo: cancelable en la gracia, informativo en el traspaso, error si falla y ausente en reposo. */
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
import RelayNotice from './RelayNotice.svelte';

const IDLE: RelayInfo = { state: 'idle', at_tokens: 200_000, deadline: null, chain: 0, from: null, to: null, reason: null };
let mounted: ReturnType<typeof mount> | null = null;

/** Monta el aviso en un contenedor nuevo. */
function render(relay: RelayInfo | undefined): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  mounted = mount(RelayNotice, { target: host, props: { relay } });
  flushSync();
  return host;
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
});

describe('RelayNotice', () => {
  it('en la gracia es un toast con cuenta atrás y botón para cancelar', () => {
    const host = render({ ...IDLE, state: 'armed', deadline: Date.now() + 9_000 });
    const toast = host.querySelector('[data-role="toast"]');
    expect(toast?.getAttribute('role')).toBe('status');
    expect(toast?.textContent).toMatch(/se releva en \d+ s/);
    expect(host.querySelector('button')?.textContent).toBe('Cancelar relevo');
  });

  it('durante el traspaso no ofrece cancelar', () => {
    const host = render({ ...IDLE, state: 'handoff' });
    expect(host.querySelector('[data-role="toast"]')?.textContent).toContain('traspaso');
    expect(host.querySelector('button')).toBeNull();
  });

  it('si falla se anuncia como alerta con el motivo', () => {
    const host = render({ ...IDLE, state: 'failed', reason: 'sin espacio' });
    const toast = host.querySelector('[data-role="toast"]');
    expect(toast?.getAttribute('role')).toBe('alert');
    expect(toast?.textContent).toContain('sin espacio');
  });

  it('en reposo o sin relevo no pinta nada', () => {
    expect(render(IDLE).querySelector('[data-role="toast"]')).toBeNull();
    expect(render(undefined).querySelector('[data-role="toast"]')).toBeNull();
  });
});
