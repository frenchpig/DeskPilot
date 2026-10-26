// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import type { SnapshotDelta } from '../ipc/types.ts';
import { ChatStore } from '../stores/chat.svelte.ts';
import type { ChatEntry } from '../types.ts';
import VirtualList from './VirtualList.svelte';

const SESSION = 's';
const VIEWPORT_PX = 600;
const STREAMING_PX = 30;
const FINAL_PX = 200;

const entry = (sequence: number): ChatEntry => ({ sequence, item: { Assistant: `texto ${sequence}` } });

function snapshot(entries: ChatEntry[], rev: number, streaming: string): SnapshotDelta {
  return {
    delta: false, history_rev: rev, history_epoch: 0, history_instance: 'i', summary: {}, history: { entries, next_before: null },
    interactions: [], model: 'm', permission_mode: 'p', collaboration_mode: 'c', streaming, thinking: '', panels_rev: '1',
  } as unknown as SnapshotDelta;
}

/** Fila de streaming (clave fija) o entrada final (clave por `sequence`): mismo total de filas, otra última clave. */
function keyOf(chat: ChatStore): (index: number) => string | number {
  return (index) => {
    const slice = chat.slice(SESSION);
    return index < slice.entries.length ? slice.entries[index].sequence : 'streaming';
  };
}

/** Devuelve a `HTMLElement.prototype` la propiedad que el test sustituyó (o la quita si venía de más arriba). */
function restore(name: 'offsetHeight' | 'clientHeight', descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
  else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
}

describe('VirtualList', () => {
  const heights = new Map<string, number>();
  const originalOffset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  const originalClient = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
  let target: HTMLElement;

  beforeEach(() => {
    // happy-dom no maqueta: el alto de cada fila sale de su texto y el de la ventana es fijo.
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => VIEWPORT_PX });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return heights.get(this.textContent?.trim() ?? '') ?? 0;
      },
    });
    heights.set('en curso', STREAMING_PX);
    heights.set('texto 2', FINAL_PX);
    heights.set('texto 1', STREAMING_PX);
    target = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    restore('offsetHeight', originalOffset);
    restore('clientHeight', originalClient);
    target.remove();
    heights.clear();
  });

  it('al pasar del streaming a la entrada final con el mismo total de filas recalcula las medidas', () => {
    const chat = new ChatStore();
    chat.apply(SESSION, snapshot([entry(1)], 1, 'en curso'), SESSION);
    const row = createRawSnippet<[number]>((index) => ({
      render: () => {
        const slice = chat.slice(SESSION);
        return `<span>${index() < slice.entries.length ? `texto ${slice.entries[index()].sequence}` : slice.streaming}</span>`;
      },
    }));
    const app = mount(VirtualList, {
      target,
      props: {
        // El total no cambia (como el `count` ya deduplicado de ChatView): solo cambian las claves.
        count: 2,
        keyOf: keyOf(chat), row, label: 'chat', follow: false,
      },
    });
    flushSync();
    const inner = target.querySelector<HTMLElement>('.vlist__inner') as HTMLElement;
    expect(target.querySelectorAll('.vlist__row')).toHaveLength(2);
    expect(parseFloat(inner.style.height)).toBe(STREAMING_PX + STREAMING_PX);

    // La respuesta se cierra: la fila de streaming pasa a ser la entrada 2; el total sigue siendo 2.
    chat.apply(SESSION, { ...snapshot([entry(1), entry(2)], 2, ''), delta: true, history: { entries: [entry(2)], next_before: null } }, SESSION);
    flushSync();
    expect(target.querySelectorAll('.vlist__row')).toHaveLength(2);
    expect(parseFloat(inner.style.height)).toBe(STREAMING_PX + FINAL_PX);
    unmount(app);
  });
});
