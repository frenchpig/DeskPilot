import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError } from '../ipc/client.ts';
import type { ConnectionStatus, SnapshotDelta } from '../ipc/types.ts';
import { DEFAULT_KEYS } from '../keys/config.ts';
import type { ChatEntry, SessionSummary } from '../types.ts';
import { LEGACY_INSTANCE, MAX_SESSIONS, ChatStore } from './chat.svelte.ts';
import { InteractionsStore, MissionsStore, PanelsStore } from './collections.svelte.ts';
import { ConnectionStore, HEALTH_COPY, SERVICE_COPY, recoveredText } from './connection.svelte.ts';
import { LibraryStore } from './library.svelte.ts';
import { MAX_ENTRIES, capEntries, prependEntries, upsertEntries } from './merge.ts';
import { NOTICE_MS, PaletteStore } from './palette.svelte.ts';
import { Resource } from './resource.svelte.ts';
import { SessionsStore, groupProjects } from './sessions.svelte.ts';
import { SettingsStore, parseView } from './settings.svelte.ts';

const note = (sequence: number, text = String(sequence)): ChatEntry => ({ sequence, item: { Note: text } });
const range = (from: number, to: number): ChatEntry[] => Array.from({ length: to - from + 1 }, (_, i) => note(from + i));
const seqs = (entries: readonly ChatEntry[]): number[] => entries.map((e) => e.sequence);

const summary = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => ({
  id, label: id, project: 'p1', cwd: `/w/${id}`, agent: 'claude', status: 'idle', active_agents: 0, revision: 1,
  capabilities: { compact: true, permissions: true, questions: true, images: true, model_selection: true, collaboration_mode: true, accepts_while_busy: true },
  end_reason: null, end_detail: null, silent_since: null,
  ...over,
});

function snap(over: Partial<SnapshotDelta> & { entries?: ChatEntry[]; next_before?: number | null } = {}): SnapshotDelta {
  const { entries = [], next_before = null, ...rest } = over;
  return {
    delta: true, history_rev: 1, history_epoch: 0, history_instance: 'i1', summary: summary('s'),
    history: { entries, next_before }, interactions: [], model: 'm', permission_mode: 'default', collaboration_mode: 'default',
    streaming: '', thinking: '', panels_rev: '1', ...rest,
  };
}

describe('merge', () => {
  it('upsertEntries: camino rápido, reemplazo por sequence y orden', () => {
    const base = range(1, 3);
    expect(seqs(upsertEntries(base, range(4, 5)))).toEqual([1, 2, 3, 4, 5]);
    expect(upsertEntries(base, [])).toBe(base);
    const merged = upsertEntries(base, [note(2, 'nuevo'), note(0)]);
    expect(seqs(merged)).toEqual([0, 1, 2, 3]);
    expect(merged[2].item).toEqual({ Note: 'nuevo' });
    expect(base[1].item).toEqual({ Note: '2' });
    expect(seqs(upsertEntries([], [note(5), note(4)]))).toEqual([4, 5]);
    expect(seqs(upsertEntries(base, [note(5), note(4)]))).toEqual([1, 2, 3, 4, 5]);
  });

  it('prependEntries: sin duplicados y solo lo anterior', () => {
    const { entries, added } = prependEntries(range(10, 12), [note(8), note(9), note(9), note(10), note(7)]);
    expect(seqs(entries)).toEqual([7, 8, 9, 10, 11, 12]);
    expect(added).toBe(3);
    expect(prependEntries([], range(1, 2)).added).toBe(2);
    expect(prependEntries(range(5, 6), range(7, 9))).toEqual({ entries: range(5, 6), added: 0 });
  });

  it('capEntries: conserva las más recientes e informa de dónde recortó', () => {
    expect(capEntries(range(1, 5), 5)).toEqual({ entries: range(1, 5), trimmedBefore: null });
    const capped = capEntries(range(1, 12), 10);
    expect(seqs(capped.entries)).toEqual(range(3, 12).map((e) => e.sequence));
    expect(capped.trimmedBefore).toBe(3);
    expect(MAX_ENTRIES).toBe(10_000);
  });
});

describe('ChatStore', () => {
  let chat: ChatStore;
  beforeEach(() => {
    chat = new ChatStore();
  });

  it('vacío por defecto y syncParams pide el historial completo', () => {
    expect(chat.slice('x').entries).toEqual([]);
    expect(chat.slice(null).entries).toEqual([]);
    expect(chat.has('x')).toBe(false);
    expect(chat.syncParams('x')).toEqual({ after_rev: 0 });
  });

  it('un snapshot completo reemplaza y un delta de la misma ejecución fusiona por sequence', () => {
    expect(chat.apply('a', snap({ delta: false, history_rev: 3, entries: [note(2), note(1)], next_before: 1 }))).toBe('replaced');
    expect(seqs(chat.slice('a').entries)).toEqual([1, 2]);
    expect(chat.slice('a').nextBefore).toBe(1);
    expect(chat.syncParams('a')).toEqual({ after_rev: 3, history_instance: 'i1' });

    expect(chat.apply('a', snap({ history_rev: 5, entries: [note(2, 'editada'), note(3)], streaming: 'parcial' }))).toBe('merged');
    expect(seqs(chat.slice('a').entries)).toEqual([1, 2, 3]);
    expect(chat.slice('a').entries[1].item).toEqual({ Note: 'editada' });
    expect(chat.slice('a').streaming).toBe('parcial');
    expect(chat.slice('a').nextBefore).toBe(1);
  });

  it('otra ejecución o un /clear (epoch) reemplazan aunque llegue como delta', () => {
    chat.apply('a', snap({ delta: false, entries: range(1, 3) }));
    expect(chat.apply('a', snap({ history_instance: 'i2', entries: [note(9)] }))).toBe('replaced');
    expect(seqs(chat.slice('a').entries)).toEqual([9]);
    expect(chat.apply('a', snap({ history_instance: 'i2', history_epoch: 4, history_rev: 9, entries: [note(20)] }))).toBe('replaced');
    expect(seqs(chat.slice('a').entries)).toEqual([20]);
  });

  it('un delta con revisión anterior a la conocida se ignora', () => {
    chat.apply('a', snap({ delta: false, history_rev: 10, entries: [note(1)] }));
    expect(chat.apply('a', snap({ history_rev: 7, entries: [note(2)] }))).toBe('stale');
    expect(seqs(chat.slice('a').entries)).toEqual([1]);
  });

  it('un completo viejo (delta:false) tras un delta nuevo no pisa la copia', () => {
    chat.apply('a', snap({ delta: false, history_rev: 4, entries: range(1, 4) }));
    expect(chat.apply('a', snap({ history_rev: 6, entries: [note(5), note(6)] }))).toBe('merged');
    expect(chat.apply('a', snap({ delta: false, history_rev: 5, entries: range(1, 5) }))).toBe('stale');
    expect(seqs(chat.slice('a').entries)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(chat.slice('a').historyRev).toBe(6);
    // Con un servicio sin delta las revisiones son sintéticas y se reinician con el seguimiento: no cuentan como viejas.
    chat.apply('legacy', snap({ delta: false, history_instance: LEGACY_INSTANCE, history_rev: 9, entries: range(1, 3) }));
    expect(chat.apply('legacy', snap({ delta: false, history_instance: LEGACY_INSTANCE, history_rev: 1, entries: range(1, 4) }))).toBe('replaced');
    expect(seqs(chat.slice('legacy').entries)).toEqual([1, 2, 3, 4]);
  });

  it('un completo de un servicio antiguo reemplaza: un /clear no deja visible lo anterior', () => {
    chat.apply('legacy', snap({ delta: false, history_instance: LEGACY_INSTANCE, history_rev: 3, entries: range(1, 5) }));
    chat.apply('legacy', snap({ delta: false, history_instance: LEGACY_INSTANCE, history_rev: 4, entries: [note(6)] }));
    expect(seqs(chat.slice('legacy').entries)).toEqual([6]);
  });

  it('un completo que no se solapa con la copia la reemplaza: no deja un hueco sin rellenar', () => {
    chat.apply('a', snap({ delta: false, history_rev: 5, entries: range(1, 50) }));
    expect(chat.apply('a', snap({ delta: false, history_rev: 9, entries: range(200, 250), next_before: 200 }))).toBe('replaced');
    const s = chat.slice('a');
    expect(seqs(s.entries)).toEqual(range(200, 250).map((e) => e.sequence));
    expect(s.nextBefore).toBe(200);
    // Si se toca (la última entrada de la copia es la primera del completo), sí se conserva lo anterior.
    chat.apply('b', snap({ delta: false, history_rev: 5, entries: range(1, 50) }));
    expect(chat.apply('b', snap({ delta: false, history_rev: 6, entries: range(50, 80), next_before: 50 }))).toBe('merged');
    expect(seqs(chat.slice('b').entries)).toHaveLength(80);
  });

  it('un delta sin copia local no crea una rebanada parcial', () => {
    expect(chat.apply('a', snap({ history_rev: 8, entries: [note(8), note(9)] }))).toBe('orphan');
    expect(chat.has('a')).toBe(false);
    expect(chat.size).toBe(0);
  });

  it('un completo de la misma ejecución conserva las páginas anteriores y su nextBefore', () => {
    chat.apply('a', snap({ delta: false, history_rev: 5, entries: range(11, 20), next_before: 11 }));
    chat.prepend('a', { entries: range(1, 10), next_before: null });
    expect(seqs(chat.slice('a').entries)).toHaveLength(20);
    // Reinicio del seguimiento: solo llega la última página, con la última entrada cambiada.
    expect(chat.apply('a', snap({ delta: false, history_rev: 5, entries: [...range(16, 19), note(20, 'cambiada')], next_before: 16 }))).toBe('merged');
    const s = chat.slice('a');
    expect(seqs(s.entries)).toEqual(range(1, 20).map((e) => e.sequence));
    expect(s.entries[19].item).toEqual({ Note: 'cambiada' });
    expect(s.nextBefore).toBeNull();
    // Si no hay nada anterior a la página recibida, manda el nextBefore del servicio.
    chat.apply('b', snap({ delta: false, entries: range(5, 6), next_before: 5 }));
    chat.apply('b', snap({ delta: false, entries: range(5, 7), next_before: 3 }));
    expect(chat.slice('b').nextBefore).toBe(3);
    // Otra época sigue reemplazando.
    chat.apply('a', snap({ delta: false, history_epoch: 2, entries: [note(30)] }));
    expect(seqs(chat.slice('a').entries)).toEqual([30]);
    // Un completo vacío de la misma ejecución vacía la copia.
    chat.apply('b', snap({ delta: false, entries: [] }));
    expect(chat.slice('b').entries).toEqual([]);
  });

  it('recorta a 10 000 entradas y marca desde dónde pedir más historia', () => {
    chat.apply('a', snap({ delta: false, entries: range(1, MAX_ENTRIES) }));
    chat.apply('a', snap({ history_rev: 2, entries: range(MAX_ENTRIES + 1, MAX_ENTRIES + 5) }));
    const s = chat.slice('a');
    expect(s.entries).toHaveLength(MAX_ENTRIES);
    expect(s.entries[0].sequence).toBe(6);
    expect(s.nextBefore).toBe(6);
  });

  it('prepend añade historia anterior; con el tope lleno no añade', () => {
    chat.apply('a', snap({ delta: false, entries: range(101, 110), next_before: 101 }));
    expect(chat.prepend('a', { entries: range(91, 100), next_before: 91 })).toBe(10);
    expect(chat.slice('a').nextBefore).toBe(91);
    expect(chat.prepend('a', { entries: [], next_before: null })).toBe(0);
    expect(chat.slice('a').nextBefore).toBeNull();
    expect(chat.prepend('zzz', { entries: range(1, 2), next_before: null })).toBe(0);

    chat.apply('full', snap({ delta: false, entries: range(1001, 1000 + MAX_ENTRIES) }));
    expect(chat.prepend('full', { entries: range(1, 10), next_before: 1 })).toBe(0);
    chat.apply('almost', snap({ delta: false, entries: range(1001, 1000 + MAX_ENTRIES - 3) }));
    expect(chat.prepend('almost', { entries: range(1, 10), next_before: 1 })).toBe(3);
    expect(chat.slice('almost').entries).toHaveLength(MAX_ENTRIES);
    expect(chat.slice('almost').nextBefore).toBe(8);
  });

  it('LRU de 8 sesiones: expulsa la menos reciente y avisa; nunca la protegida', () => {
    const evicted: string[] = [];
    chat.onEvict = (s) => evicted.push(s);
    for (let i = 1; i <= MAX_SESSIONS; i++) chat.apply(`s${i}`, snap({ delta: false, entries: [note(i)] }));
    expect(chat.size).toBe(MAX_SESSIONS);
    chat.touch('s1');
    chat.touch('nada');
    chat.apply('s9', snap({ delta: false, entries: [note(9)] }), 's2');
    expect(evicted).toEqual(['s3']);
    expect(chat.has('s1') && chat.has('s2')).toBe(true);
    chat.apply('s10', snap({ delta: false, entries: [note(10)] }), 's4');
    expect(evicted).toEqual(['s3', 's2']);
    expect(chat.size).toBe(MAX_SESSIONS);
  });

  it('drop elimina una sesión o todas', () => {
    chat.apply('a', snap({ delta: false, entries: [note(1)] }));
    chat.apply('b', snap({ delta: false, entries: [note(1)] }));
    chat.drop('a');
    chat.drop('a');
    expect(chat.has('a')).toBe(false);
    expect(chat.has('b')).toBe(true);
    chat.drop(null);
    expect(chat.size).toBe(0);
  });

  it('marca y desmarca la carga de historia anterior', () => {
    chat.setLoadingOlder('a', true);
    expect(chat.loadingOlder.has('a')).toBe(true);
    chat.setLoadingOlder('a', false);
    expect(chat.loadingOlder.has('a')).toBe(false);
  });
});

describe('SessionsStore', () => {
  let s: SessionsStore;
  const list = [summary('a'), summary('b', { project: 'p2' }), summary('c', { status: 'ended' }), summary('d')];
  beforeEach(() => {
    s = new SessionsStore();
    s.set(list);
  });

  it('abre las sesiones vivas y activa la primera', () => {
    expect(s.openTabs).toEqual(['a', 'b', 'd']);
    expect(s.activeId).toBe('a');
    expect(s.active?.id).toBe('a');
    expect(s.tabs.map((t) => t.id)).toEqual(['a', 'b', 'd']);
    expect(s.projects.map((p) => [p.name, p.sessions.length])).toEqual([['p1', 2], ['p2', 1]]);
  });

  it('una actualización posterior no reabre pestañas cerradas y retira las que ya no existen', () => {
    s.close('b');
    s.set(list.filter((x) => x.id !== 'd'));
    expect(s.openTabs).toEqual(['a']);
    s.set([]);
    expect(s.activeId).toBeNull();
    const empty = new SessionsStore();
    empty.set([]);
    expect(empty.activeId).toBeNull();
    empty.set([summary('z', { status: 'ended' })]);
    expect(empty.activeId).toBeNull();
    expect(empty.projects).toEqual([]);
  });

  it('open, close y cycleTab', () => {
    s.upsert(summary('c', { status: 'interrupted' }));
    s.open('c');
    expect(s.openTabs).toContain('c');
    expect(s.activeId).toBe('c');
    s.open('inexistente');
    expect(s.activeId).toBe('c');
    s.cycleTab(1);
    expect(s.activeId).toBe('a');
    s.cycleTab(-1);
    expect(s.activeId).toBe('c');
    s.close('c');
    expect(s.activeId).toBe('d');
    s.close('nada');
    s.close('d');
    expect(s.activeId).toBe('b');
    const none = new SessionsStore();
    none.cycleTab(1);
    expect(none.activeId).toBeNull();
  });

  it('retira la finalizada del árbol y permite reabrir su historial, incluso al reconectar', () => {
    s.open('b');
    const ended = summary('b', { status: 'ended' });
    s.upsert(ended);
    expect(s.activeId).toBe('d');
    expect(s.openTabs).not.toContain('b');
    expect(s.projects.flatMap((p) => p.sessions).map((item) => item.id)).not.toContain('b');
    s.open('b');
    expect(s.activeId).toBe('b');
    s.set(list.map((item) => item.id === 'b' ? ended : item));
    expect(s.openTabs).toContain('b');
    expect(s.projects.flatMap((p) => p.sessions).map((item) => item.id)).not.toContain('b');
    const restored = new SessionsStore();
    restored.restore(['b', 'a'], 'b');
    restored.set(s.list);
    expect(restored.openTabs).toEqual(['b', 'a']);
    expect(restored.activeId).toBe('b');
  });

  it('al finalizar la última sesión no queda una selección fantasma', () => {
    const only = new SessionsStore();
    only.restore([], null);
    only.set([summary('a')]);
    only.upsert(summary('a', { status: 'ended' }));
    expect(only.activeId).toBeNull();
    expect(only.projects).toEqual([]);
  });

  it('goto, cycleProject y upsert', () => {
    s.goto(1);
    expect(s.activeId).toBe('b');
    s.goto(8);
    expect(s.activeId).toBe('b');
    s.cycleProject(-1);
    expect(s.active?.project).toBe('p1');
    s.cycleProject(1);
    expect(s.active?.project).toBe('p2');
    s.upsert(summary('a', { label: 'nuevo' }));
    s.upsert(summary('n'));
    expect(s.list.find((x) => x.id === 'a')?.label).toBe('nuevo');
    expect(s.list.some((x) => x.id === 'n')).toBe(true);
    new SessionsStore().cycleProject(1);
  });

  describe('relevo de sesión', () => {
    const relay = (state: 'armed' | 'handoff' | 'failed' | 'done', over: Partial<NonNullable<SessionSummary['relay']>> = {}): SessionSummary['relay'] =>
      ({ state, at_tokens: 0, deadline: null, chain: 0, from: null, to: null, reason: null, ...over });
    const done = (id: string, to: string): SessionSummary => summary(id, { relay: relay('done', { to }) });

    it('al terminar el relevo la nueva ocupa el hueco de la vieja y toma el foco si la vieja era la activa', () => {
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      s.upsert(summary('a', { relay: relay('handoff') }));
      const seen = vi.fn();
      s.onRelayed = seen;
      s.upsert(done('a', 'n'));
      expect(s.openTabs).toEqual(['n', 'b', 'd']);
      expect(s.activeId).toBe('n');
      expect(seen).toHaveBeenCalledWith('a', 'n');
    });

    it('si la vieja no era la activa, la nueva ocupa su hueco sin quitar el foco', () => {
      s.open('b');
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      s.upsert(summary('a', { relay: relay('handoff') }));
      s.upsert(done('a', 'n'));
      expect(s.openTabs).toEqual(['n', 'b', 'd']);
      expect(s.activeId).toBe('b');
    });

    it('no salta mientras el relevo está en curso ni si falla', () => {
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      s.upsert(summary('a', { relay: relay('handoff') }));
      s.upsert(summary('a', { relay: relay('failed', { reason: 'sin espacio' }) }));
      expect(s.openTabs).toEqual(['a', 'b', 'd']);
      expect(s.activeId).toBe('a');
    });

    it('un relevo ya terminado en la lista inicial o repetido no vuelve a mover las pestañas', () => {
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      s.upsert(done('a', 'n'));
      s.open('a');
      s.upsert(done('a', 'n'));
      expect(s.activeId).toBe('a');
      const fresh = new SessionsStore();
      fresh.set([done('a', 'n'), summary('n')]);
      expect(fresh.activeId).toBe('a');
      expect(fresh.openTabs).toEqual(['a', 'n']);
    });

    it('si la nueva aún no figura en la lista, el cambio espera a que llegue', () => {
      s.upsert(summary('a', { relay: relay('handoff') }));
      s.upsert(done('a', 'n'));
      expect(s.activeId).toBe('a');
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      expect(s.activeId).toBe('n');
      expect(s.openTabs).toEqual(['n', 'b', 'd']);
    });

    it('sin pestaña abierta de la vieja no hay nada que cambiar', () => {
      s.close('a');
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      s.upsert(summary('a', { relay: relay('handoff') }));
      s.upsert(done('a', 'n'));
      expect(s.openTabs).toEqual(['b', 'd']);
    });

    it('un cambio en espera se descarta si la vieja pierde su pestaña antes de que llegue la nueva', () => {
      s.upsert(summary('a', { relay: relay('handoff') }));
      s.upsert(done('a', 'n'));
      s.close('a');
      s.upsert(summary('b'));
      s.open('a');
      s.upsert(summary('n', { relay: relay('handoff', { from: 'a' }) }));
      expect(s.activeId).toBe('a');
      expect(s.openTabs).toEqual(['b', 'd', 'a']);
    });

    it('un cambio en espera se descarta si la vieja desaparece de la lista', () => {
      s.upsert(summary('a', { relay: relay('handoff') }));
      s.upsert(done('a', 'n'));
      s.set([summary('b'), summary('d')]);
      s.set([summary('a'), summary('b'), summary('d')]);
      s.open('a');
      s.set([summary('a'), summary('b'), summary('d'), summary('n')]);
      expect(s.activeId).toBe('a');
      expect(s.openTabs).toEqual(['b', 'd', 'a']);
    });

    it('la lista completa también aplica el cambio', () => {
      s.set([summary('a', { relay: relay('handoff') }), summary('n', { relay: relay('handoff', { from: 'a' }) }), summary('b'), summary('d')]);
      s.set([done('a', 'n'), summary('n', { relay: relay('handoff', { from: 'a' }) }), summary('b'), summary('d')]);
      expect(s.activeId).toBe('n');
    });
  });

  it('meta solo cambia si hay diferencias', () => {
    s.setMeta('a', { model: 'm', permissionMode: 'plan', collaborationMode: 'default' });
    const first = s.meta;
    s.setMeta('a', { model: 'm', permissionMode: 'plan', collaborationMode: 'default' });
    expect(s.meta).toBe(first);
    s.setMeta('a', { model: 'otro', permissionMode: 'plan', collaborationMode: 'default' });
    expect(s.meta.a.model).toBe('otro');
  });

  it('el orden recordado no cambia al cerrar sesiones ni al llegar la lista en otro orden', () => {
    const s = new SessionsStore();
    s.set([summary('x', { project: 'z' }), summary('y', { project: 'a' }), summary('w', { project: 'z' })]);
    expect(s.projects.map((p) => [p.name, p.sessions.map((e) => e.id)])).toEqual([['z', ['x', 'w']], ['a', ['y']]]);
    s.set([summary('y', { project: 'a' }), summary('w', { project: 'z' }), summary('x', { status: 'ended', project: 'z' })]);
    expect(s.projects.map((p) => p.name)).toEqual(['z', 'a']);
    s.set([summary('y', { project: 'a' }), summary('w', { project: 'z' }), summary('n', { project: 'z' })]);
    expect(s.projects[0].sessions.map((e) => e.id)).toEqual(['w', 'n']);
    const fresh = new SessionsStore();
    fresh.restoreOrder(s.order, s.projectOrder);
    fresh.set([summary('y', { project: 'a' }), summary('w', { project: 'z' })]);
    expect(fresh.projects.map((p) => p.name)).toEqual(['z', 'a']);
  });

  it('groupProjects conserva el orden de aparición', () => {
    expect(groupProjects([summary('x', { project: 'z' }), summary('y', { project: 'a' })]).map((p) => p.name)).toEqual(['z', 'a']);
  });
});

describe('ConnectionStore', () => {
  const status = (over: Partial<ConnectionStatus>): ConnectionStatus => ({
    state: 'connected', transport: 'mock', features: ['shared_sessions_v1', 'snapshot_delta_v1', 'library_v1', 'models_v1', 'panel_data_v2'], latency_ms: 3, attempt: 0, message: null, ...over,
  });

  it('avisos según el estado', () => {
    const c = new ConnectionStore();
    expect(c.banner?.text).toMatch(/Conectando/);
    expect(c.online).toBe(false);
    c.set(status({}));
    expect(c.online && c.banner === null && !c.legacy).toBe(true);
    c.set(status({ state: 'reconnecting', attempt: 2 }));
    expect(c.banner).toMatchObject({ tone: 'warn', text: expect.stringContaining('intento 2') });
    c.set(status({ state: 'reconnecting' }));
    expect(c.banner?.text).not.toMatch(/intento/);
    c.set(status({ state: 'offline', message: 'sin servicio' }));
    expect(c.banner).toEqual({ tone: 'danger', text: 'sin servicio' });
    c.set(status({ state: 'offline' }));
    expect(c.banner?.text).toMatch(/Sin conexión/);
  });

  it('la salud del servicio avisa por gravedad y ofrece reiniciarlo', () => {
    const c = new ConnectionStore();
    c.set(status({}));
    expect(c.unhealthy || c.canRestart).toBe(false);
    c.setHealth({ safe_mode: true, degraded: false, persistent_failure: false });
    expect(c.banner).toMatchObject({ tone: 'warn', text: HEALTH_COPY.safe.text });
    expect(c.canRestart).toBe(true);
    c.setHealth({ safe_mode: true, degraded: true, persistent_failure: false });
    expect(c.banner?.text).toBe(HEALTH_COPY.degraded.text);
    c.setHealth({ safe_mode: true, degraded: true, persistent_failure: true });
    expect(c.banner).toMatchObject({ tone: 'danger', text: HEALTH_COPY.persistent.text });
    c.setService({ phase: 'draining', busy: 1, interrupted: null });
    expect(c.canRestart, 'ya se está reiniciando').toBe(false);
    c.setService({ phase: 'normal', busy: null, interrupted: null });
    c.setHealth({ safe_mode: false, degraded: false, persistent_failure: false });
    expect(c.banner).toBeNull();
    c.set(status({ state: 'offline' }));
    expect(c.canRestart, 'caído también se puede reiniciar').toBe(true);
  });

  it('el reinicio gracioso recorre drenaje, reconexión y aviso final, y se apaga solo', () => {
    const c = new ConnectionStore();
    c.set(status({ features: ['shared_sessions_v1', 'snapshot_delta_v1', 'library_v1', 'models_v1', 'panel_data_v2', 'drain_v1'] }));
    expect(c.banner).toBeNull();
    c.setService({ phase: 'draining', busy: 3, interrupted: null });
    expect(c.draining && c.restartInProgress).toBe(true);
    expect(c.banner).toEqual({ tone: 'info', text: 'Reiniciando el servicio para actualizar… esperando 3 turnos' });
    c.setService({ phase: 'draining', busy: 1, interrupted: null });
    expect(c.banner?.text).toMatch(/esperando 1 turno$/);
    c.setService({ phase: 'draining', busy: 0, interrupted: null });
    expect(c.banner?.text).toBe('Reiniciando el servicio para actualizar…');
    c.setService({ phase: 'restarting', busy: null, interrupted: null });
    c.set(status({ state: 'reconnecting', attempt: 1 }));
    expect(c.banner).toMatchObject({ tone: 'warn', text: expect.stringContaining('se está reiniciando') });
    expect(c.banner?.text).not.toMatch(/intento/);
    c.set(status({}));
    c.setService({ phase: 'updated', busy: null, interrupted: null });
    expect(c.banner).toEqual({ tone: 'info', text: SERVICE_COPY.updated });
    c.setService({ phase: 'normal', busy: null, interrupted: null });
    expect(c.banner).toBeNull();
    expect(c.restartInProgress).toBe(false);
  });

  it('tras una caída el aviso cuenta las sesiones interrumpidas y no promete reanudar', () => {
    const c = new ConnectionStore();
    c.set(status({}));
    c.setService({ phase: 'recovered', busy: null, interrupted: 3 });
    expect(c.banner).toMatchObject({ tone: 'warn', text: 'El servicio se reinició tras una caída; 3 sesiones quedaron interrumpidas.' });
    expect(c.banner?.text).not.toMatch(/reanudando/);
    c.setService({ phase: 'recovered', busy: null, interrupted: 1 });
    expect(c.banner?.text).toBe('El servicio se reinició tras una caída; 1 sesión quedó interrumpida.');
    for (const none of [0, null]) expect(recoveredText(none)).toBe('El servicio se reinició tras una caída.');
  });

  it('linkLost solo es cierto con el enlace en reconnecting u offline', () => {
    const c = new ConnectionStore();
    const lost = (state: ConnectionStatus['state']) => { c.set(status({ state })); return c.linkLost; };
    expect(['connecting', 'connected', 'degraded'].map((s) => lost(s as ConnectionStatus['state']))).toEqual([false, false, false]);
    expect([lost('reconnecting'), lost('offline')]).toEqual([true, true]);
  });

  it('si el servicio nunca vuelve, manda el aviso de sin conexión sobre el de reinicio', () => {
    const c = new ConnectionStore();
    c.set(status({}));
    c.setService({ phase: 'restarting', busy: null, interrupted: null });
    c.set(status({ state: 'offline', message: 'sin servicio' }));
    expect(c.banner).toEqual({ tone: 'danger', text: 'sin servicio' });
  });

  it('un servicio sin drain_v1 no emite fase y no muestra nada de reinicio', () => {
    const c = new ConnectionStore();
    c.set(status({}));
    expect(c.service).toEqual({ phase: 'normal', busy: null, interrupted: null });
    expect(c.draining || c.restartInProgress || c.banner !== null).toBe(false);
  });

  it('un servicio sin snapshot_delta_v1 es modo degradado con aviso informativo', () => {
    const c = new ConnectionStore();
    c.set(status({ state: 'degraded', features: [] }));
    expect(c.legacy).toBe(true);
    expect(c.banner?.tone).toBe('info');
  });

  it('explica qué falta y qué hacer con un servicio sin biblioteca, y avisa si no aloja chats', () => {
    const c = new ConnectionStore();
    c.set(status({ features: ['shared_sessions_v1'] }));
    expect(c.noSessions).toBe(false);
    expect(c.missing.join(' ')).toMatch(/carpetas del servidor.*catálogo de modelos/);
    expect(c.banner?.detail).toMatch(/Sin carpetas del servidor.*Actualiza el servicio cuando no haya misiones/);
    c.set(status({ features: ['block', 'resolve', 'board_rev'] }));
    expect(c.noSessions).toBe(true);
    expect(c.banner).toMatchObject({ tone: 'warn', text: expect.stringContaining('no puede alojar chats') });
    c.set(status({ features: [] }));
    expect(c.noSessions).toBe(false);
  });
});

describe('InteractionsStore, PanelsStore, MissionsStore', () => {
  const perm = (id: string, revision = 1) => ({ id, revision, kind: 'permission' as const, payload: { request_id: id, tool: 'Bash', input: {}, suggestions: [], description: '' } });

  it('interacciones: cabeza, cambios idénticos no reasignan, drop y clear', () => {
    const s = new InteractionsStore();
    expect(s.head('a')).toBeNull();
    expect(s.head(null)).toBeNull();
    s.set('a', [perm('1'), perm('2')]);
    expect(s.head('a')?.id).toBe('1');
    const before = s.list('a');
    s.set('a', [perm('1'), perm('2')]);
    expect(s.list('a')).toBe(before);
    s.set('a', [perm('1', 2), perm('2')]);
    expect(s.list('a')).not.toBe(before);
    s.drop('a');
    s.drop('a');
    expect(s.list('a')).toEqual([]);
    s.set('b', [perm('x')]);
    s.clear();
    expect(s.list('b')).toEqual([]);
  });

  it('paneles: solo cambian con otra huella', () => {
    const s = new PanelsStore();
    const panels = { plan: { title: 't', steps: [] }, diff: { files: [] }, usage: {} } as never;
    expect(s.panels('a')).toBeNull();
    expect(s.panels(null)).toBeNull();
    s.set('a', panels, 'r1');
    expect(s.rev('a')).toBe('r1');
    const first = s.panels('a');
    s.set('a', { ...(panels as object) } as never, 'r1');
    expect(s.panels('a')).toBe(first);
    s.set('a', panels, 'r2');
    expect(s.rev('a')).toBe('r2');
    s.drop('a');
    s.drop('a');
    expect(s.rev('a')).toBeUndefined();
    s.set('b', panels, 'x');
    s.clear();
    expect(s.panels('b')).toBeNull();
  });

  it('misiones: ignora tableros con revisión anterior', () => {
    const s = new MissionsStore();
    s.set({ revision: 5, missions: [], activity: 0 });
    s.set({ revision: 3, missions: [{ id: 'x', title: 'x', state: 'done', updated_at: 1 }], activity: 0 });
    expect(s.board?.revision).toBe(5);
    s.set({ revision: 6, missions: [], activity: 0 });
    expect(s.board?.revision).toBe(6);
  });
});

describe('Resource', () => {
  it('idle → loading → ready y no recarga salvo force', async () => {
    const r = new Resource<number>();
    const fetcher = vi.fn().mockResolvedValue(7);
    const p = r.load(fetcher);
    expect(r.status).toBe('loading');
    await p;
    expect(r.status).toBe('ready');
    expect(r.data).toBe(7);
    await r.load(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await r.load(fetcher, true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('comparte la carga en curso y conserva el dato bueno tras un fallo', async () => {
    const r = new Resource<number>();
    let resolve!: (n: number) => void;
    const slow = vi.fn(() => new Promise<number>((res) => (resolve = res)));
    const a = r.load(slow);
    const b = r.load(slow);
    expect(a).toBe(b);
    resolve(1);
    await a;
    await r.load(() => Promise.reject(new IpcError('unavailable', 'caído')), true);
    expect(r.status).toBe('error');
    expect(r.error).toBe('caído');
    expect(r.data).toBe(1);
    await r.load(() => Promise.reject('texto'), true);
    expect(r.error).toBe('texto');
    r.reset();
    expect([r.status, r.data, r.error]).toEqual(['idle', null, null]);
  });
});

describe('LibraryStore', () => {
  it('carga listas, usa el reloj del servicio y abre archivos', async () => {
    const calls: string[] = [];
    const ipc = {
      kind: 'mock', start: vi.fn(),
      call: vi.fn(async (cmd: string, args: unknown) => {
        calls.push(`${cmd}:${JSON.stringify(args)}`);
        if (cmd === 'usage_get') return { now: 1000, agents: [] };
        if (cmd.endsWith('_list')) return [{ path: 'a.md', title: 'A', modified: 1 }];
        return '# Contenido';
      }),
    } as never;
    const lib = new LibraryStore();
    expect(lib.now).toBeGreaterThan(1_000_000);
    await lib.loadUsage(ipc);
    expect(lib.now).toBe(1000);
    await Promise.all([lib.loadDocs(ipc), lib.loadPlans(ipc), lib.loadPlans(ipc, true)]);
    expect(lib.docs.data?.[0].path).toBe('a.md');
    await lib.open(ipc, 'docs', 'a.md');
    expect(lib.content.data).toBe('# Contenido');
    await lib.open(ipc, 'plans', 'p.md');
    expect(calls).toContain('plans_read:{"path":"p.md"}');
    expect(lib.openKind).toBe('plans');
  });
});

describe('SettingsStore y PaletteStore', () => {
  afterEach(() => vi.useRealTimers());

  it('setKeys valida y cae a los atajos por defecto con el motivo', () => {
    const s = new SettingsStore();
    s.setKeys({ ...DEFAULT_KEYS, quit: 'f2' });
    expect(s.keysError).toMatch(/keys\.quit/);
    expect(s.keys.quit).toBe('f10');
    s.setKeys({ ...DEFAULT_KEYS, quit: 'f11' });
    expect(s.keysError).toBeNull();
    expect(s.keymap.label('quit')).toBe('F11');
  });

  it('load lee settings_get y tolera un fallo', async () => {
    const s = new SettingsStore();
    await s.load({ call: async () => ({ keys: { ...DEFAULT_KEYS, quit: 'f11' }, fields: [{ section: 'ui', key: 'notify', value: 'off' }] }) } as never);
    expect(s.keymap.label('quit')).toBe('F11');
    expect(s.notify).toBe('off');
    await s.load({ call: async () => { throw new IpcError('unavailable', 'x'); } } as never);
    expect(s.keymap.label('quit')).toBe('F10');
  });

  it('parseView valida', () => {
    expect(parseView('docs')).toBe('docs');
    expect(parseView('otra')).toBe('chat');
    expect(parseView(null, 'usage')).toBe('usage');
  });

  it('la paleta alterna y el aviso desaparece solo', () => {
    vi.useFakeTimers();
    const p = new PaletteStore();
    p.toggle();
    expect(p.open).toBe(true);
    p.say('hola');
    p.say('adiós');
    expect(p.notice).toBe('adiós');
    vi.advanceTimersByTime(NOTICE_MS - 1);
    expect(p.notice).toBe('adiós');
    vi.advanceTimersByTime(2);
    expect(p.notice).toBeNull();
  });
});
