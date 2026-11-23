// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { connection, interactions, palette, rt, sessions, startRuntime } from '../../lib/stores/index.ts';
import { composeIpc } from '../shell/boot.ts';
import {
  answerQuestions, cancelQuestions, compactSession, cycleModel, cyclePermission, discardQueued, FALLBACK_MODES, nextIn, pauseQueue,
  resolveInteraction, resolvePermission, resumeQueue, sendMessage, setCollaboration, setModel, setPermissionMode,
} from './actions.ts';
import { attachments } from './attachments.svelte.ts';
import { extras } from './extras.svelte.ts';
import { models as catalog } from '../shell/models.svelte.ts';
import { tap } from './tap.ts';
import { allow } from './interactions.ts';

let ipc: MockIpc;
const sent = () => ipc.calls.filter((c) => c.cmd === 'session_command').map((c) => (c.args as { command: { type: string; data: Record<string, unknown> } }).command);

beforeAll(async () => {
  ipc = new MockIpc({ stream: 'off', history: 10 });
  await composeIpc(ipc, [tap], { '/src/features/chat/mock.ts': () => import('./mock.ts'), '/src/features/shell/mock.ts': () => import('../shell/mock.ts') });
  await startRuntime(ipc);
  await rt().sync.show('s1');
});

beforeEach(() => {
  ipc.calls.length = 0;
  sessions.open('s1');
});

describe('listas circulares', () => {
  it('nextIn da la vuelta y arranca por el primero si el actual no está', () => {
    expect(nextIn(['a', 'b', 'c'], 'a')).toBe('b');
    expect(nextIn(['a', 'b', 'c'], 'c')).toBe('a');
    expect(nextIn(['a', 'b'], 'zzz')).toBe('a');
    expect(nextIn([], 'a')).toBeNull();
  });
});

describe('enviar', () => {
  it('manda el texto recortado con los adjuntos subidos y los consume', async () => {
    const up = { addBytes: async () => ({ id: 'att-9', name: 'a.png', bytes: 4, media_type: 'image/png' }), addPath: async () => { throw new Error('x'); }, remove: async () => undefined };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await attachments.addBytes(up, 's1', 'a.png', png);
    expect(await sendMessage('  mira esto  ')).toBe(true);
    expect(sent().at(-1)).toEqual({ type: 'send', data: { session: 's1', text: 'mira esto', attachments: ['att-9'] } });
    expect(attachments.list('s1')).toEqual([]);
  });

  it('no envía vacío, ni sin sesión, ni con una subida en curso', async () => {
    expect(await sendMessage('   ')).toBe(false);
    let finish: (a: never) => void = () => undefined;
    const up = { addBytes: () => new Promise((r) => { finish = r as never; }), addPath: async () => { throw new Error('x'); }, remove: async () => undefined } as never;
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pending = attachments.addBytes(up, 's1', 'a.png', png);
    expect(await sendMessage('hola')).toBe(false);
    expect(palette.notice).toMatch(/terminen de subirse/);
    finish({ id: 'z', name: 'a.png', bytes: 1, media_type: 'image/png' } as never);
    await pending;
    attachments.consumed('s1');
    expect(sent().some((c) => c.type === 'send')).toBe(false);
    const active = sessions.activeId;
    sessions.activeId = null;
    expect(await sendMessage('hola')).toBe(false);
    sessions.activeId = active;
  });

  it('solo adjuntos también se puede enviar', async () => {
    const up = { addBytes: async () => ({ id: 'att-1', name: 'a.pdf', bytes: 4, media_type: 'application/pdf' }), addPath: async () => { throw new Error('x'); }, remove: async () => undefined };
    await attachments.addBytes(up, 's1', 'a.pdf', new TextEncoder().encode('%PDF-1'));
    expect(await sendMessage('')).toBe(true);
    expect(sent().at(-1)?.data).toMatchObject({ text: '', attachments: ['att-1'] });
  });
});

describe('modelo, permisos y colaboración', () => {
  it('F7 pasa al siguiente modelo del catálogo y sin catálogo avisa', async () => {
    const models = extras.of('s1').models;
    expect(models.length).toBeGreaterThan(1);
    const current = sessions.meta.s1?.model ?? '';
    expect(await cycleModel()).toBe(true);
    expect(sent().at(-1)).toEqual({ type: 'set_model', data: { session: 's1', model: models[(models.indexOf(current) + 1) % models.length] } });
    // Sin modelos en los paneles el catálogo de `models_list` basta; sin ninguno de los dos, avisa.
    extras.ingest('s1', { available_models: [] });
    expect(await cycleModel()).toBe(true);
    catalog.clear();
    const call = vi.spyOn(rt().ipc, 'call').mockRejectedValueOnce(new Error('sin models_v1'));
    expect(await cycleModel()).toBe(false);
    expect(palette.notice).toMatch(/catálogo de modelos/);
    call.mockRestore();
    extras.ingest('s1', { available_models: models });
    expect(await setModel('')).toBe(false);
  });

  it('Shift+Tab recorre los modos del servicio o los de respaldo', async () => {
    extras.ingest('s1', { permission_modes: ['default', 'plan', 'force'] });
    await vi.waitFor(() => expect(sessions.meta.s1?.permissionMode).toBeTruthy());
    const current = sessions.meta.s1?.permissionMode ?? '';
    expect(await cyclePermission()).toBe(true);
    const expected = ['default', 'plan', 'force'][(['default', 'plan', 'force'].indexOf(current) + 1) % 3];
    expect(sent().at(-1)?.data.mode).toBe(expected);
    extras.ingest('s1', { permission_modes: [] });
    expect(await cyclePermission()).toBe(true);
    expect(FALLBACK_MODES).toContain(sent().at(-1)?.data.mode);
    expect(await setPermissionMode('')).toBe(false);
  });

  it('compactar con instrucciones las envía; sin compact_instructions_v1 compacta igual y avisa', async () => {
    expect(await compactSession('conserva los tests')).toBe(true);
    expect(sent().at(-1)).toEqual({ type: 'compact', data: { session: 's1', instructions: 'conserva los tests' } });
    expect(palette.notice).not.toMatch(/no admite instrucciones/);
    const status = connection.status;
    connection.status = { ...status, features: status.features.filter((f) => f !== 'compact_instructions_v1') };
    try {
      expect(await compactSession('conserva los tests')).toBe(true);
      expect(sent().at(-1)).toEqual({ type: 'compact', data: { session: 's1' } });
      expect(palette.notice).toMatch(/el servicio no admite instrucciones; reinícialo/);
      palette.say('');
      expect(await compactSession()).toBe(true);
      expect(palette.notice).not.toMatch(/no admite instrucciones/);
    } finally {
      connection.status = status;
    }
  });

  it('compactar exige la capacidad del agente y la colaboración solo existe en Codex', async () => {
    expect(await compactSession()).toBe(true);
    expect(sent().at(-1)?.type).toBe('compact');
    const summary = sessions.list.find((s) => s.id === 's1')!;
    sessions.upsert({ ...summary, capabilities: { ...summary.capabilities, compact: false, collaboration_mode: false } });
    ipc.calls.length = 0;
    expect(await compactSession()).toBe(false);
    expect(palette.notice).toMatch(/no admite compactar/);
    expect(await setCollaboration('plan')).toBe(false);
    expect(palette.notice).toMatch(/solo existe en Codex/);
    expect(sent()).toEqual([]);
    sessions.upsert({ ...summary, capabilities: { ...summary.capabilities, collaboration_mode: true } });
    expect(await setCollaboration('plan')).toBe(true);
    expect(sent().at(-1)).toEqual({ type: 'set_collaboration_mode', data: { session: 's1', mode: 'plan' } });
    sessions.upsert(summary);
  });
});

describe('cola de mensajes', () => {
  it('pausar, reanudar y descartar actualizan la cola', async () => {
    (globalThis as unknown as { __chatMock: { queue: (s: string, t: string[]) => void } }).__chatMock.queue('s1', ['uno', 'dos']);
    const [first] = extras.of('s1').queue.items;
    expect(await pauseQueue()).toBe(true);
    expect(extras.of('s1').queue.paused).toBe(true);
    expect(await resumeQueue()).toBe(true);
    expect(extras.of('s1').queue.paused).toBe(false);
    expect(await discardQueued(first.id)).toBe(true);
    expect(extras.of('s1').queue.items.map((i) => i.text)).toEqual(['dos']);
    expect(sent().map((c) => c.type)).toEqual(['pause_queue', 'resume_queue', 'discard_queued']);
  });

  it('reanudar con una entrega dudosa se rechaza con el motivo', async () => {
    (globalThis as unknown as { __chatMock: { queue: (s: string, t: string[], p: boolean, u: boolean) => void } }).__chatMock.queue('s1', ['dudoso'], true, true);
    expect(await resumeQueue()).toBe(false);
    expect(palette.notice).toMatch(/dudoso/);
    expect(extras.of('s1').queue.paused).toBe(true);
  });
});

describe('resolver interacciones', () => {
  it('un permiso se resuelve con su revisión esperada y desaparece de inmediato', async () => {
    const head = interactions.head('s1')!;
    expect(head.kind).toBe('permission');
    expect(await resolvePermission(head, { kind: 'allow' })).toBe(true);
    const call = sent().at(-1)!;
    expect(call).toMatchObject({ type: 'resolve', data: { session: 's1', interaction_id: head.id, expected_revision: head.revision, reply: { type: 'allow', data: { updates: [] } } } });
    expect(interactions.head('s1')?.id).not.toBe(head.id);
  });

  it('las reglas, el modo del plan, el motivo y las respuestas viajan en la forma del protocolo', async () => {
    const head = { id: 'x', revision: 1, kind: 'permission', payload: {} } as never;
    const replies: unknown[] = [];
    vi.spyOn(rt().actions, 'run').mockImplementation(async (c) => { replies.push((c as { data: { reply: unknown } }).data.reply); return true; });
    await resolvePermission(head, { kind: 'rules', rules: [{ r: 1 }] });
    await resolvePermission(head, { kind: 'plan', mode: 'acceptEdits' });
    await resolvePermission(head, { kind: 'deny', reason: 'no toques esto' });
    await resolvePermission(head, { kind: 'deny' });
    await answerQuestions(head, { p: 'x' });
    await cancelQuestions(head);
    expect(replies).toEqual([
      { type: 'allow', data: { updates: [{ r: 1 }] } },
      { type: 'allow', data: { updates: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] } },
      { type: 'deny', data: { reason: 'no toques esto' } },
      { type: 'deny', data: { reason: '' } },
      { type: 'answers', data: { answers: { p: 'x' } } },
      { type: 'deny', data: { reason: 'Pregunta cancelada' } },
    ]);
    vi.restoreAllMocks();
  });

  it('si el servicio la rechaza (conflicto de revisión) se pide el estado real', async () => {
    const head = interactions.head('s1')!;
    const stale = { ...head, revision: head.revision + 99 };
    const fetch = vi.spyOn(rt().sync, 'fetch');
    expect(await resolveInteraction(stale, allow())).toBe(false);
    expect(palette.notice).toMatch(/cambió/);
    expect(fetch).toHaveBeenCalledWith('s1');
    await vi.waitFor(() => expect(interactions.head('s1')?.id).toBe(head.id));
    fetch.mockRestore();
  });

  it('sin sesión activa no hace nada', async () => {
    sessions.activeId = null;
    expect(await resolveInteraction({ id: 'a', revision: 1, kind: 'permission', payload: {} } as never, allow())).toBe(false);
    expect(await pauseQueue()).toBe(false);
    expect(await cycleModel()).toBe(false);
    expect(await cyclePermission()).toBe(false);
    expect(await discardQueued('x')).toBe(false);
    expect(await resumeQueue()).toBe(false);
  });
});
