import { describe, expect, it } from 'vitest';
import type { SyncMsg } from '../../lib/ipc/types.ts';
import { asJson } from '../../lib/types.ts';
import { EMPTY_EXTRAS, ExtrasStore, parseQueue, parseSlashCommands } from './extras.svelte.ts';
import { tap } from './tap.ts';
import { extras as shared } from './extras.svelte.ts';

describe('extras de la sesión', () => {
  it('lee la cola y descarta filas inválidas', () => {
    expect(parseQueue({ paused: true, items: [{ id: 'a', text: 't', uncertain: true, attachments: ['x.png', 3] }, { text: 'sin id' }, 4] })).toEqual({
      paused: true, items: [{ id: 'a', text: 't', uncertain: true, attachments: ['x.png'] }],
    });
    expect(parseQueue({ items: [] })).toEqual({ paused: false, items: [] });
    expect(parseQueue(null)).toBeNull();
    expect(parseQueue({ items: 5 })).toBeNull();
  });

  it('lee los comandos / con descripción o solo el nombre', () => {
    expect(parseSlashCommands([{ name: 'compact', description: 'Compacta' }, 'init', { nombre: 'x' }, 7])).toEqual([
      { name: 'compact', description: 'Compacta' }, { name: 'init', description: '' },
    ]);
    expect(parseSlashCommands('x')).toEqual([]);
  });

  it('incorpora panels y lo que falta conserva el valor anterior', () => {
    const s = new ExtrasStore();
    expect(s.of('s1')).toBe(EMPTY_EXTRAS);
    expect(s.of(null)).toBe(EMPTY_EXTRAS);
    s.ingest('s1', { queue: { paused: false, items: [{ id: 'q', text: 'a' }] }, slash_commands: ['init'], available_models: ['m1', 'm2'], permission_modes: ['default'] });
    s.ingest('s1', { context_tokens: 5 });
    expect(s.of('s1')).toMatchObject({ models: ['m1', 'm2'], permissionModes: ['default'], slashCommands: [{ name: 'init' }] });
    expect(s.of('s1').queue.items).toHaveLength(1);
    s.ingest('s1', { queue: { paused: true, items: [] } });
    expect(s.of('s1').queue).toEqual({ paused: true, items: [] });
    s.ingest('s1', 'no es un objeto');
    s.ingest('s1', [1]);
    expect(s.of('s1').queue.paused).toBe(true);
  });

  it('setQueue cambia solo la cola y drop olvida una sesión o todas', () => {
    const s = new ExtrasStore();
    s.ingest('a', { available_models: ['m'] });
    s.setQueue('a', { paused: true, items: [] });
    expect(s.of('a').models).toEqual(['m']);
    expect(s.of('a').queue.paused).toBe(true);
    s.ingest('b', { available_models: ['n'] });
    s.drop('a');
    s.drop('zzz');
    expect(s.of('a')).toBe(EMPTY_EXTRAS);
    expect(s.of('b').models).toEqual(['n']);
    s.drop(null);
    expect(s.of('b')).toBe(EMPTY_EXTRAS);
  });

  it('recuerda como máximo 16 sesiones (las más recientes)', () => {
    const s = new ExtrasStore();
    for (let i = 0; i < 20; i++) s.ingest(`s${i}`, { available_models: ['m'] });
    expect(s.of('s0')).toBe(EMPTY_EXTRAS);
    expect(s.of('s19').models).toEqual(['m']);
  });
});

describe('observador del canal', () => {
  const summary = { id: 's9' } as never;
  const snapshot = (panels?: unknown) => ({ delta: false, history_rev: 1, history_epoch: 0, history_instance: 'i', summary, history: { entries: [], next_before: null }, interactions: [], model: '', permission_mode: '', collaboration_mode: '', streaming: '', thinking: '', panels_rev: '1', panels: panels === undefined ? undefined : asJson(panels) });

  it('toma los panels de los deltas, de los mensajes de paneles y de los snapshots', () => {
    shared.drop(null);
    tap.message?.({ type: 'delta', data: { session: 's9', snapshot: snapshot({ available_models: ['a'] }) } } as SyncMsg);
    expect(shared.of('s9').models).toEqual(['a']);
    tap.message?.({ type: 'delta', data: { session: 's9', snapshot: snapshot() } } as SyncMsg);
    expect(shared.of('s9').models).toEqual(['a']);
    tap.message?.({ type: 'panels', data: { session: 's9', panels: asJson({ available_models: ['b'] }), panels_rev: '2' } });
    expect(shared.of('s9').models).toEqual(['b']);
    tap.result?.('sessions_snapshot', { session: 's9' }, { panels: { available_models: ['c'] } });
    expect(shared.of('s9').models).toEqual(['c']);
    tap.result?.('sessions_snapshot', { session: 's9' }, {});
    tap.result?.('sessions_list', {}, { panels: { available_models: ['z'] } });
    expect(shared.of('s9').models).toEqual(['c']);
    tap.message?.({ type: 'resync', data: { session: 's9', reason: 'x' } });
    expect(shared.of('s9')).toBe(EMPTY_EXTRAS);
    tap.message?.({ type: 'status', data: {} as never });
  });
});
