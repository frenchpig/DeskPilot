// @vitest-environment happy-dom
/** Medidor de contexto: porcentaje, caso sin ventana (no se inventa %) y menú con la semana al 82 %. */
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
import { WEEK_SECS } from '../panels/calc.ts';
import type { AccountLimits } from '../panels/limits.ts';
import ContextMeter from './ContextMeter.svelte';

const NOW = 1_000_000;
const NO_LIMITS: AccountLimits = { five: null, week: null };
let mounted: ReturnType<typeof mount> | null = null;

/** Monta el medidor en un contenedor nuevo. */
function render(props: { contextTokens: number; contextWindow: number; limits: AccountLimits; relay?: RelayInfo }): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  mounted = mount(ContextMeter, { target: host, props: { ...props, now: NOW } });
  flushSync();
  return host;
}

afterEach(() => {
  if (mounted) unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
});

describe('ContextMeter', () => {
  it('muestra el porcentaje de contexto en el botón', () => {
    const host = render({ contextTokens: 50_000, contextWindow: 200_000, limits: NO_LIMITS });
    expect(host.querySelector('.ctxmeter__num')?.textContent).toBe('25 %');
    expect(host.querySelector('.ctxmeter')?.getAttribute('data-tone')).toBe('ok');
  });

  it('sin ventana no inventa porcentaje ni barra', () => {
    const host = render({ contextTokens: 50_000, contextWindow: 0, limits: NO_LIMITS });
    expect(host.querySelector('.ctxmeter__num')?.textContent).toBe('—');
    expect(host.querySelector('.ctxmeter__bar')).toBeNull();
    host.querySelector<HTMLButtonElement>('.ctxmeter__btn')?.click();
    flushSync();
    expect(host.querySelector('.ctxmeter__pop')?.textContent).toContain('no informa la ventana');
    expect(host.querySelector('[role="meter"]')).toBeNull();
  });

  it('el menú lista la semana al 82 % y la ventana de 5 h, y Escape lo cierra', () => {
    const limits: AccountLimits = {
      five: { utilization: 0.3, resets_at: NOW + 3600 },
      week: { utilization: 0.82, resets_at: NOW + WEEK_SECS / 2 },
    };
    const host = render({ contextTokens: 150_000, contextWindow: 200_000, limits });
    expect(host.querySelector('.ctxmeter')?.getAttribute('data-tone')).toBe('warn');
    const btn = host.querySelector<HTMLButtonElement>('.ctxmeter__btn');
    btn?.click();
    flushSync();
    const meters = [...host.querySelectorAll('[role="meter"]')];
    expect(meters.map((m) => m.getAttribute('aria-label'))).toEqual(['Contexto', 'Semana', 'Ventana de 5 horas']);
    expect(meters[1]?.getAttribute('aria-valuenow')).toBe('82');
    expect(meters[0]?.querySelectorAll('.mark[data-kind="threshold"]')).toHaveLength(2);
    expect(meters[1]?.querySelectorAll('.mark[data-kind="pace"]')).toHaveLength(1);
    expect(meters[1]?.getAttribute('aria-valuetext')).toContain('sobre ritmo');
    host.querySelector('.ctxmeter')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    flushSync();
    expect(host.querySelector('.ctxmeter__pop')).toBeNull();
  });

  it('con relevo de sesión marca su umbral en la barra y sin él no hay marca', () => {
    const relay: RelayInfo = { state: 'idle', at_tokens: 200_000, deadline: null, chain: 0, from: null, to: null, reason: null };
    const host = render({ contextTokens: 100_000, contextWindow: 1_000_000, limits: NO_LIMITS, relay });
    host.querySelector<HTMLButtonElement>('.ctxmeter__btn')?.click();
    flushSync();
    const mark = host.querySelector<HTMLElement>('[data-mark="relay"]');
    expect(mark?.style.getPropertyValue('--at')).toBe('0.2');
    expect(host.querySelectorAll('.mark[data-kind="threshold"]')).toHaveLength(2);
    unmount(mounted!);
    mounted = null;
    document.body.replaceChildren();
    const plain = render({ contextTokens: 100_000, contextWindow: 1_000_000, limits: NO_LIMITS });
    plain.querySelector<HTMLButtonElement>('.ctxmeter__btn')?.click();
    flushSync();
    expect(plain.querySelector('[data-mark="relay"]')).toBeNull();
  });

  it('sin lectura de límites lo dice en el menú', () => {
    const host = render({ contextTokens: 1_000, contextWindow: 200_000, limits: NO_LIMITS });
    host.querySelector<HTMLButtonElement>('.ctxmeter__btn')?.click();
    flushSync();
    expect(host.querySelector('.ctxmeter__pop')?.textContent).toContain('Aún no hay lectura de límites');
  });
});
