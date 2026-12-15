// @vitest-environment happy-dom
/** Aviso del relevo: cancelable en la gracia, informativo en el traspaso, error si falla y ausente en reposo. */
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
import { cancelRelay, relaySession } from './actions.ts';
import RelayNotice from './RelayNotice.svelte';

vi.mock('./actions.ts', () => ({ cancelRelay: vi.fn(async () => true), relaySession: vi.fn(async () => true) }));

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
  vi.clearAllMocks();
});

const live = (host: HTMLElement): Element | null => host.querySelector('[data-role="relay-live"]');
const buttons = (host: HTMLElement): string[] => [...host.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');

describe('RelayNotice', () => {
  it('la región de estado está siempre montada, también en reposo, para que sus cambios se anuncien', () => {
    expect(live(render(IDLE))?.getAttribute('role')).toBe('status');
    expect(live(render(undefined))?.getAttribute('role')).toBe('status');
    expect(render(IDLE).querySelector('[data-role="toast"]')).toBeNull();
  });

  it('en la gracia la cuenta atrás se oculta a los lectores y el texto fijo los avisa; ofrece quedarse', () => {
    const host = render({ ...IDLE, state: 'armed', deadline: Date.now() + 9_000 });
    const toast = host.querySelector('[data-role="toast"]');
    expect(toast?.querySelector('[aria-hidden="true"]')?.textContent).toMatch(/Paso a una sesión nueva en \d+ s y cierro esta\./);
    expect(live(host)?.querySelector('.sr-only')?.textContent).not.toMatch(/\d/);
    expect(buttons(host)).toEqual(['Quedarme aquí']);
  });

  it('durante el traspaso marca la región como ocupada y no ofrece nada', () => {
    const host = render({ ...IDLE, state: 'handoff' });
    expect(live(host)?.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('[data-role="toast"]')?.textContent).toContain('traspaso');
    expect(buttons(host)).toEqual([]);
  });

  it('si falla se anuncia con urgencia, con el motivo, y ofrece reintentar o descartar', () => {
    const host = render({ ...IDLE, state: 'failed', reason: 'sin espacio' });
    expect(live(host)?.getAttribute('aria-live')).toBe('assertive');
    expect(host.querySelector('[data-role="toast"]')?.textContent).toContain('sin espacio');
    expect(buttons(host)).toEqual(['Reintentar', 'Descartar']);
  });

  it('los botones llaman a su acción', () => {
    const gracia = render({ ...IDLE, state: 'armed', deadline: Date.now() + 9_000 });
    gracia.querySelector('button')?.click();
    expect(cancelRelay).toHaveBeenCalledTimes(1);
    const fallo = render({ ...IDLE, state: 'failed', reason: 'x' });
    const [retry, dismiss] = [...fallo.querySelectorAll('button')];
    retry.click();
    expect(relaySession).toHaveBeenCalledTimes(1);
    dismiss.click();
    expect(cancelRelay).toHaveBeenCalledTimes(2);
  });

  it('una sesión ya relevada lo dice sin botones', () => {
    const host = render({ ...IDLE, state: 'done', to: 'b' });
    expect(host.querySelector('[data-role="toast"]')?.textContent).toContain('ya se relevó');
    expect(buttons(host)).toEqual([]);
  });
});
