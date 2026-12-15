/**
 * Servidor simulado para desarrollo y Playwright. Reproduce la semántica del servicio real:
 * revisiones por entrada, `after_rev` / `history_instance`, `delta:false` cuando el cliente debe
 * reemplazar su copia, páginas de 200, `request_id` con deduplicación y empujes por el canal.
 */
import { DEFAULT_KEYS } from '../keys/config.ts';
import { AGENT_USAGE, MOCK_NOW, PROJECTS, STREAM_SCRIPT, makeHistory, makeSnapshot, swarmAgents, swarmWorking } from '../../mocks/fixtures.ts';
import { DEFAULT_STUB_SEED, createServiceStub, type StubService } from '../../mocks/service-stub.ts';
import { DOC_ENTRIES,DOC_FILES, MISSION_BOARD, PLAN_ENTRIES, PLAN_FILES } from '../../mocks/library.ts';
import { MockPermissions } from '../../mocks/permissions.ts';
import { MockWorktrees } from '../../mocks/worktrees.ts';
import { parseMarkdown } from '../md/parse.ts';
import { asJson, type ChatEntry, type Interaction, type Panels, type SessionSummary } from '../types.ts';
import { IpcError, type IpcClient } from './client.ts';
import type { Attachment } from './gen/index.ts';
import { DEFAULT_MOCK_OPTIONS, MAX_PAGE_SIZE, MOCK_RELAY_GRACE_MS, type MockOptions } from './mock-options.ts';
import type { RelayInfo } from './gen/index.ts';

/** Relevo en reposo de una sesión de la maqueta (umbral de Codex y Cursor). */
const MOCK_RELAY: RelayInfo = { state: 'idle', at_tokens: 200_000, deadline: null, chain: 0, from: null, to: null, reason: null };
import type { CallArgs, CallResult, CallableName, InteractionReply, SessionCommand, SnapshotDelta, SyncMsg } from './types.ts';

interface SnapshotRequest { session: string; after_rev?: number | null; history_instance?: string | null; panels_rev?: string | null }
interface HistoryRequest { session: string; before?: number | null; limit?: number | null }

export { DEFAULT_MOCK_OPTIONS, MAX_PAGE_SIZE, type MockOptions };
/** Cadencia de entrega del streaming (el núcleo limita a 20 Hz). */
export const STREAM_INTERVAL_MS = 50;
const CHARS_PER_TICK = 14;
const LOOP_PAUSE_MS = 4000;
const REPLY_DELAY_MS = 350;
/** Texto del guion en el que se congela el streaming para capturas deterministas. */
const FROZEN_MARKER = 'Los tres comparten';

/** Capacidades que anuncia un servicio antiguo. */
const LEGACY_FEATURES = ['shared_sessions_v1'];

/** Tamaño máximo de un adjunto (igual que el servicio y el puente). */
const MAX_ATTACHMENT_BYTES = 16 * 1024 * 1024;

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0): boolean => sig.every((v, i) => b[at + i] === v);

/** Tipo de un adjunto por sus primeros bytes, o `null` si no es una imagen ni un PDF admitidos. */
function sniffAttachment(b: Uint8Array): string | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return startsWith(b, [0x25, 0x50, 0x44, 0x46]) ? 'application/pdf' : null;
}

interface Stored { entry: ChatEntry; rev: number }

interface SessionData {
  transcript: Stored[];
  rev: number;
  instance: string;
  epoch: number;
  interactions: Interaction[];
  panels: Panels;
  panelsRev: number;
  streaming: string;
  model: string;
  permissionMode: string;
}

/** Nota que deja el servicio en el chat al resolver una interacción. */
function replyNote(reply: InteractionReply): string {
  if (reply.type === 'deny') return 'Permiso denegado.';
  if (reply.type === 'answers') return 'Respuestas enviadas al agente.';
  return reply.data.updates.length > 0 ? 'Permiso concedido y recordado para esta sesión.' : 'Permiso concedido.';
}

const MAIN_SESSION = 's1';
const EMPTY_PANELS: Panels = {
  plan: { title: 'Sin plan', steps: [] },
  diff: { files: [] },
  usage: { five_hour: { utilization: 0, resets_at: MOCK_NOW }, seven_day: { utilization: 0, resets_at: MOCK_NOW }, context: { used: 0, window: 200_000 } },
};

export class MockIpc implements IpcClient {
  readonly kind = 'mock' as const;
  readonly opts: MockOptions;
  private listener: ((msg: SyncMsg) => void) | null = null;
  private sessions: SessionSummary[] = [];
  private data = new Map<string, SessionData>();
  private visible: string | null = null;
  private streamTimer: ReturnType<typeof setInterval> | undefined;
  private loopTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly seen = new Map<string, { ok: boolean }>();
  private instanceCounter = 0;
  /** El servicio simulado drena (`simulateRestart`): rechaza crear y reabrir sesiones, como `drain_v1`. */
  private draining = false;
  /** Cada reinicio simulado (o `reset`) incrementa; uno anterior deja de avanzar. */
  private restartGen = 0;
  private attachmentCounter = 0;
  /** Ajustes del servicio e instalación (revisión, riesgo, avance por sondeo), como `src/desktop_settings.rs`. */
  private service: StubService = createServiceStub(DEFAULT_STUB_SEED);
  /** Reglas de permisos de los agentes, como `src/permission_rules.rs`. */
  private permissions = new MockPermissions();
  /** Limpieza de worktrees (`worktrees_cleanup`), como `src/worktrees.rs`. */
  private worktrees = new MockWorktrees();
  /** Contador de llamadas por comando; lo usan las pruebas para comprobar qué viajó por IPC. */
  readonly calls: { cmd: string; args: unknown }[] = [];

  constructor(opts: Partial<MockOptions> = {}) {
    this.opts = { ...DEFAULT_MOCK_OPTIONS, ...opts };
    this.reset();
  }

  /** Restaura el estado inicial (también lo usa la paleta: «Reiniciar la conversación de ejemplo»). */
  reset(): void {
    this.restartGen += 1;
    this.draining = false;
    this.stopStream();
    this.seen.clear();
    this.service = createServiceStub(DEFAULT_STUB_SEED);
    this.permissions = new MockPermissions();
    this.worktrees = new MockWorktrees();
    this.sessions = this.opts.empty ? [] : PROJECTS.flatMap((p) => p.sessions.map((s) => ({ ...s, active_agents: s.id === MAIN_SESSION ? swarmWorking(this.opts.swarm) : s.active_agents })));
    if (this.opts.relay) this.sessions = this.sessions.map((s) => (s.id === MAIN_SESSION ? { ...s, relay: { ...MOCK_RELAY, state: 'armed', deadline: Date.now() + MOCK_RELAY_GRACE_MS } } : s));
    this.data = new Map(this.sessions.map((s) => [s.id, this.createData(s)]));
    this.instanceCounter += 1;
    if (this.opts.stream === 'frozen' && !this.opts.empty) this.mainData().streaming = STREAM_SCRIPT.slice(0, STREAM_SCRIPT.indexOf(FROZEN_MARKER));
    if (this.listener) {
      this.emit({ type: 'sessions', data: this.sessions });
      this.resyncAll('reinicio de la maqueta');
      if (this.opts.stream === 'live' && !this.opts.empty) this.startReply(MAIN_SESSION, true);
    }
  }

  async start(onMessage: (msg: SyncMsg) => void): Promise<() => void> {
    this.listener = onMessage;
    this.emit({ type: 'status', data: this.status('connecting') });
    this.emit({ type: 'status', data: this.status('connected') });
    this.emit({ type: 'sessions', data: this.sessions });
    this.emit({ type: 'missions', data: MISSION_BOARD });
    if (this.opts.stream === 'live' && !this.opts.empty) this.startReply(MAIN_SESSION, true);
    return () => {
      this.listener = null;
      this.stopStream();
    };
  }

  /**
   * Cambia en caliente la ronda de subagentes de la sesión principal (las pruebas ven subir y hundirse los bloques).
   *
   * @param n subagentes de la ronda (`swarmAgents`); 0 la vacía.
   */
  setSwarm(n: number): void {
    const d = this.mainData();
    d.panels = { ...d.panels, agents: swarmAgents(n) } as Panels;
    d.panelsRev += 1;
    this.updateSummary(MAIN_SESSION, { active_agents: swarmWorking(n) });
    if (this.visible === MAIN_SESSION) this.pushFull(MAIN_SESSION);
  }

  /** Adjunto simulado: valida el formato por los primeros bytes (PNG, JPEG, GIF, WebP, PDF) y devuelve un id propio. */
  async uploadBytes(name: string, bytes: Uint8Array): Promise<Attachment> {
    const media = sniffAttachment(bytes);
    this.calls.push({ cmd: 'attachment_add_bytes', args: { name, bytes: bytes.length, media_type: media ?? '' } });
    if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) throw new IpcError('invalid_request', `el adjunto debe pesar entre 1 B y ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MiB`);
    if (!media) throw new IpcError('invalid_request', `${name}: no es una imagen (PNG, JPEG, GIF, WebP) ni un PDF`);
    this.attachmentCounter += 1;
    return { id: `att-${this.attachmentCounter}`, name, bytes: bytes.length, media_type: media };
  }

  async call<K extends CallableName>(cmd: K, ...args: CallArgs<K>): Promise<CallResult<K>> {
    this.calls.push({ cmd, args: args[0] });
    if (this.opts.latencyMs > 0) await new Promise((r) => setTimeout(r, this.opts.latencyMs));
    return this.dispatch(cmd, (args[0] ?? {}) as Record<string, unknown>) as CallResult<K>;
  }

  /**
   * Simula un corte del puente: el cliente ve `reconnecting` y luego un resync completo.
   *
   * @param holdMs milisegundos que dura el corte antes de recuperarse.
   */
  simulateOutage(holdMs = 0): void {
    this.emit({ type: 'status', data: this.status('reconnecting', 1) });
    const recover = (): void => {
      this.instanceCounter += 1;
      for (const d of this.data.values()) d.instance = `mock-${this.instanceCounter}`;
      this.emit({ type: 'status', data: this.status('connected') });
      this.resyncAll('el servicio se reinició');
    };
    if (holdMs > 0) setTimeout(recover, holdMs);
    else recover();
  }

  /**
   * Simula un reinicio gracioso del servicio (`drain_v1`): drena turnos, cae el enlace, vuelve con otra instancia
   * y avisa de que las sesiones se reanudan. Durante el drenaje los envíos se aceptan y crear o reabrir se rechaza.
   *
   * @param opts `busy` turnos iniciales; `stepMs` por turno terminado; `downMs` con el enlace caído; `updatedMs` que dura el aviso final.
   * @returns promesa que se resuelve al apagarse el aviso (o al interrumpirlo otro reinicio o `reset`).
   */
  async simulateRestart(opts: { busy?: number; stepMs?: number; downMs?: number; updatedMs?: number } = {}): Promise<void> {
    const { busy = 2, stepMs = 400, downMs = 600, updatedMs = 1500 } = opts;
    const gen = ++this.restartGen;
    const wait = (ms: number): Promise<boolean> => new Promise((resolve) => setTimeout(() => resolve(gen === this.restartGen), ms));
    this.draining = true;
    for (let left = busy; left >= 0; left--) {
      this.emit({ type: 'service', data: { phase: 'draining', busy: left, interrupted: null } });
      if (left > 0 && !(await wait(stepMs))) return;
    }
    if (!(await wait(stepMs))) return;
    this.emit({ type: 'service', data: { phase: 'restarting', busy: null, interrupted: null } });
    this.emit({ type: 'status', data: this.status('reconnecting', 1) });
    if (!(await wait(downMs))) return;
    this.instanceCounter += 1;
    for (const d of this.data.values()) d.instance = `mock-${this.instanceCounter}`;
    this.draining = false;
    this.emit({ type: 'status', data: this.status('connected') });
    this.resyncAll('el servicio se reinició');
    this.emit({ type: 'service', data: { phase: 'updated', busy: null, interrupted: null } });
    if (await wait(updatedMs)) this.emit({ type: 'service', data: { phase: 'normal', busy: null, interrupted: null } });
  }

  /** Como el núcleo real: un resync por sesión y, para la visible, la copia completa que le sigue. */
  private resyncAll(reason: string): void {
    for (const session of this.data.keys()) this.emit({ type: 'resync', data: { session, reason } });
    if (this.visible && this.data.has(this.visible)) this.pushFull(this.visible);
  }

  private status(state: 'connecting' | 'connected' | 'reconnecting', attempt = 0) {
    return {
      state, transport: 'mock' as const, attempt, message: null,
      features: this.opts.legacy ? LEGACY_FEATURES : [...LEGACY_FEATURES, 'sessions_watch_wait_v1', 'snapshot_delta_v1', 'library_v1', 'panel_data_v2', 'panel_items_v1', 'task_blocker_v1', 'models_v1', 'conversation_delete_v1', 'queue_edit_v1', 'agent_activity_v1', 'drain_v1', 'permissions_v1', 'tool_detail_v1', 'worktrees_cleanup_v1', 'compact_instructions_v1'],
      latency_ms: state === 'connected' ? 4 : null,
    };
  }

  private emit(msg: SyncMsg): void {
    this.listener?.(msg);
  }

  private mainData(): SessionData {
    return this.data.get(MAIN_SESSION) as SessionData;
  }

  /**
   * Aplica `?perm=` a las interacciones iniciales de la sesión principal.
   *
   * @param all guion completo (permiso y pregunta).
   * @returns todas si `perm` no se indicó, solo el permiso con `perm=1` y ninguna con `perm=0`.
   */
  private mainInteractions(all: Interaction[]): Interaction[] {
    if (this.opts.perm === null) return all;
    return this.opts.perm ? all.filter((i) => i.kind === 'permission') : [];
  }

  private createData(s: SessionSummary): SessionData {
    const instance = `mock-${this.instanceCounter}`;
    if (s.id === MAIN_SESSION) {
      const snap = makeSnapshot({ history: this.opts.history, questionFirst: this.opts.questionFirst });
      return {
        transcript: snap.history.entries.map((entry: ChatEntry) => ({ entry, rev: entry.sequence })),
        rev: snap.history.entries.at(-1)?.sequence ?? 0, instance, epoch: 0, interactions: this.mainInteractions(snap.interactions),
        panels: this.opts.swarm > 0 ? ({ ...snap.panels, agents: swarmAgents(this.opts.swarm) } as Panels) : snap.panels,
        panelsRev: 1, streaming: '', model: snap.model, permissionMode: snap.permission_mode,
      };
    }
    const entries = makeHistory(8);
    return {
      transcript: entries.map((entry) => ({ entry, rev: entry.sequence })), rev: entries.length, instance, epoch: 0,
      interactions: [], panels: EMPTY_PANELS, panelsRev: 1, streaming: '', model: 'claude-opus-5-5', permissionMode: 'default',
    };
  }

  private dispatch(cmd: CallableName, args: Record<string, unknown>): unknown {
    switch (cmd) {
      case 'set_visible_session': return this.setVisible(args.session as string | null, args as unknown as Partial<SnapshotRequest>);
      case 'sync_reset_follow': return this.setVisible(this.visible);
      case 'sessions_list': return this.sessions;
      case 'sessions_snapshot': return this.snapshot(args as unknown as SnapshotRequest);
      case 'sessions_history': return this.history(args as unknown as HistoryRequest);
      case 'session_command': return this.command(args.request_id as string | null | undefined, args.command as SessionCommand);
      case 'settings_get': {
        const doc = this.stub('settings_get', args) as { keys: Record<string, string> };
        return { ...doc, keys: { ...DEFAULT_KEYS, ...doc.keys } };
      }
      case 'settings_preview':
      case 'settings_save':
      case 'startup_check': return this.stub(cmd, args);
      case 'permissions_get': return this.permissions.get((args.cwd as string | null | undefined) ?? null);
      case 'permissions_update': return this.permissions.update(args);
      case 'worktrees_cleanup': return this.worktrees.cleanup(args);
      case 'plans_list': return PLAN_ENTRIES;
      case 'docs_list': return DOC_ENTRIES;
      case 'plans_read': return this.read(PLAN_FILES, args.path as string);
      case 'docs_read': return this.read(DOC_FILES, args.path as string);
      case 'graph_open': return '/tmp/deskpilot-graphify/proyecto-graph.html';
      case 'usage_get': return { now: MOCK_NOW, agents: AGENT_USAGE };
      case 'mission_board': return MISSION_BOARD;
      case 'markdown_render': return { v: 1, blocks: parseMarkdown(String(args.text ?? '')) };
      case 'service_restart': return { mode: 'graceful' };
      case 'link_status': return this.status('connected');
      case 'link_reconnect': this.emit({ type: 'status', data: this.status('connected') }); return undefined;
      case 'window_effect_set': return this.opts.nativeFx && args.effect !== 'opaque';
      case 'shell_run': return this.shellRun(args);
      case 'shell_cancel': return true;
      case 'dictation_status': return 'unsupported';
      case 'dictation_open': return undefined;
      default: throw new IpcError('unsupported', `el servidor simulado no implementa ${cmd}`);
    }
  }

  /** Atiende un comando de ajustes o instalación; los rechazos del servicio llegan como `IpcError`. */
  private stub(cmd: string, args: Record<string, unknown>): unknown {
    try {
      return this.service.handlers[cmd](args);
    } catch (e) {
      const failure = e as { code?: string; message?: string };
      if (typeof failure.code === 'string' && typeof failure.message === 'string') throw new IpcError(failure.code, failure.message);
      throw e;
    }
  }

  private read(files: Record<string, { body: string }>, path: string): string {
    const file = files[path];
    if (!file) throw new IpcError('not_found', `no existe ${path}`);
    return file.body;
  }

  private session(id: string): SessionData {
    const data = this.data.get(id);
    if (!data) throw new IpcError('not_found', `sesión desconocida: ${id}`);
    return data;
  }

  /**
   * Cambia la sesión que sigue el servidor y empuja su estado: incremental si el cliente manda una copia
   * reconocible (`after_rev` + `history_instance`), completo si no.
   */
  private setVisible(session: string | null, resume: Partial<SnapshotRequest> = {}): null {
    this.visible = session;
    if (!session) return null;
    const { after_rev, history_instance, panels_rev } = resume;
    this.emit({ type: 'delta', data: { session, snapshot: this.snapshot({ session, after_rev, history_instance, panels_rev }) } });
    return null;
  }

  /** Entradas con revisión mayor que `after`, o `null` si el cliente debe reemplazar su copia. */
  private entriesAfterRev(d: SessionData, after: number): ChatEntry[] | null {
    if (after < 0 || after > d.rev) return null;
    const changed = d.transcript.slice(d.epoch).filter((s) => s.rev > after).map((s) => s.entry);
    return changed.length <= this.opts.pageSize ? changed : null;
  }

  private snapshot(req: SnapshotRequest): SnapshotDelta {
    const d = this.session(req.session);
    const summary = this.sessions.find((s) => s.id === req.session) as SessionSummary;
    const sameRun = req.history_instance == null || req.history_instance === d.instance;
    const tail = !this.opts.legacy && sameRun && req.after_rev != null ? this.entriesAfterRev(d, req.after_rev) : null;
    const visible = d.transcript.slice(d.epoch).map((s) => s.entry);
    const page = visible.slice(-this.opts.pageSize);
    const hasOlder = visible.length > page.length;
    const panelsRev = String(d.panelsRev);
    const out: SnapshotDelta = {
      delta: tail !== null, history_rev: d.rev, history_epoch: d.epoch, history_instance: d.instance, summary,
      history: tail !== null ? { entries: tail, next_before: null } : { entries: page, next_before: hasOlder ? page[0].sequence : null },
      interactions: d.interactions, model: d.model, permission_mode: d.permissionMode, collaboration_mode: 'default',
      streaming: d.streaming, thinking: '', panels_rev: panelsRev,
    };
    if (req.panels_rev !== panelsRev) out.panels = asJson(d.panels);
    return out;
  }

  private history(req: HistoryRequest) {
    const d = this.session(req.session);
    const limit = Math.min(req.limit ?? this.opts.pageSize, this.opts.pageSize);
    const before = req.before ?? Number.POSITIVE_INFINITY;
    const older = d.transcript.slice(d.epoch).map((s) => s.entry).filter((e) => e.sequence < before);
    const entries = older.slice(-limit);
    return { entries, next_before: older.length > entries.length ? entries[0].sequence : null };
  }

  private pushFull(session: string): void {
    this.emit({ type: 'delta', data: { session, snapshot: this.snapshot({ session }) } });
  }

  private pushDelta(session: string, afterRev: number): void {
    if (session !== this.visible) return;
    const d = this.session(session);
    this.emit({ type: 'delta', data: { session, snapshot: this.snapshot({ session, after_rev: afterRev, history_instance: d.instance, panels_rev: String(d.panelsRev) }) } });
  }

  private append(session: string, item: ChatEntry['item']): number {
    const d = this.session(session);
    const before = d.rev;
    const sequence = (d.transcript.at(-1)?.entry.sequence ?? 0) + 1;
    d.rev += 1;
    d.transcript.push({ entry: { sequence, item }, rev: d.rev });
    this.pushDelta(session, before);
    return before;
  }

  private command(requestId: string | null | undefined, command: SessionCommand): { ok: boolean } {
    const known = requestId ? this.seen.get(requestId) : undefined;
    if (known) return known;
    const result = this.execute(command);
    if (requestId) this.seen.set(requestId, result);
    return result;
  }

  private execute(command: SessionCommand): { ok: boolean } {
    if (this.draining && (command.type === 'create' || command.type === 'restart')) {
      throw new IpcError('conflict', 'el servicio se está reiniciando; reintenta en unos segundos');
    }
    switch (command.type) {
      case 'send': {
        this.append(command.data.session, { User: command.data.text });
        this.startReply(command.data.session, false);
        break;
      }
      case 'interrupt': this.interrupt(command.data.session); break;
      case 'resolve': this.resolve(command.data); break;
      case 'create': this.create(command.data); break;
      case 'rename': this.updateSummary(command.data.session, { label: command.data.label }); break;
      case 'finish': this.updateSummary(command.data.session, { status: 'ended' }); break;
      case 'delete': {
        const { session, confirmation } = command.data;
        if (session !== confirmation || this.sessions.find((s) => s.id === session)?.status !== 'ended') throw new IpcError('conflict', 'Cierra y confirma la conversación antes de eliminarla.');
        this.sessions = this.sessions.filter((s) => s.id !== session);
        this.data.delete(session);
        this.emit({ type: 'sessions', data: this.sessions });
        break;
      }
      case 'set_model': this.session(command.data.session).model = command.data.model; this.pushDelta(command.data.session, this.session(command.data.session).rev); break;
      case 'set_permission_mode': this.session(command.data.session).permissionMode = command.data.mode; this.pushDelta(command.data.session, this.session(command.data.session).rev); break;
      case 'restart': this.updateSummary(command.data.session, { status: 'idle' }); this.append(command.data.session, { Note: 'Sesión reiniciada.' }); break;
      case 'compact': this.compact(command.data.session, command.data.instructions); break;
      case 'relay': this.updateSummary(command.data.session, { relay: { ...MOCK_RELAY, state: 'handoff' } }); break;
      case 'relay_cancel': this.updateSummary(command.data.session, { relay: MOCK_RELAY }); break;
    }
    return { ok: true };
  }

  private resolve(data: { session: string; interaction_id: string; expected_revision: number; reply: InteractionReply }): void {
    const d = this.session(data.session);
    const item = d.interactions.find((i) => i.id === data.interaction_id);
    if (!item) throw new IpcError('not_found', 'la interacción ya no existe');
    if (item.revision !== data.expected_revision) throw new IpcError('conflict', 'la interacción cambió');
    d.interactions = d.interactions.filter((i) => i.id !== data.interaction_id);
    this.append(data.session, { Note: replyNote(data.reply) });
  }

  private create(data: { agent: string; cwd: string }): void {
    const project = data.cwd.split('/').filter(Boolean).at(-1) ?? 'proyecto';
    const id = `s${this.sessions.length + 1}`;
    const summary: SessionSummary = {
      id, label: 'sesión nueva', project, cwd: data.cwd, agent: data.agent as SessionSummary['agent'], status: 'idle',
      active_agents: 0, revision: 1, capabilities: (this.sessions[0] ?? PROJECTS[0].sessions[0]).capabilities,
      end_reason: null, end_detail: null, silent_since: null,
    };
    this.sessions = [...this.sessions, summary];
    this.data.set(id, { ...this.createData(summary), transcript: [], rev: 0 });
    this.emit({ type: 'sessions', data: this.sessions });
  }

  /**
   * Compacta el contexto como el servicio: Claude recibe las instrucciones, Codex las ignora con un aviso
   * y Cursor lo rechaza.
   *
   * @param session sesión a compactar.
   * @param instructions indicaciones opcionales para el resumen.
   * @throws `IpcError` `unsupported` si el agente es Cursor.
   */
  private compact(session: string, instructions?: string): void {
    const agent = this.sessions.find((s) => s.id === session)?.agent;
    if (agent === 'cursor') throw new IpcError('unsupported', 'Cursor gestiona su contexto automáticamente');
    const guide = instructions?.replace(/\s+/g, ' ').trim();
    let note = 'Contexto compactado.';
    if (guide) note += agent === 'codex' ? ' Codex compacta sin instrucciones: se ignoraron las indicaciones.' : ` Indicaciones: ${guide}`;
    this.append(session, { Note: note });
  }

  private updateSummary(session: string, patch: Partial<SessionSummary>): void {
    this.sessions = this.sessions.map((s) => (s.id === session ? { ...s, ...patch, revision: s.revision + 1 } : s));
    this.emit({ type: 'sessions', data: this.sessions });
  }

  private interrupt(session: string): void {
    const d = this.session(session);
    this.stopStream();
    if (d.streaming) {
      const text = d.streaming;
      d.streaming = '';
      this.append(session, { Assistant: text });
    }
    this.setStatus(session, 'idle');
  }

  private setStatus(session: string, status: SessionSummary['status']): void {
    if (this.sessions.find((s) => s.id === session)?.status !== status) this.updateSummary(session, { status });
  }

  /** Disparo simulado: no ejecuta nada; `fail` o vacio se rechazan como el núcleo. */
  private shellRun(args: Record<string, unknown>): {
    job: string; cwd: string; command: string; stdout: string; stderr: string;
    exit_code: number | null; canceled: boolean; timed_out: boolean; truncated: boolean; duration_ms: number;
  } {
    const command = String(args.command ?? '').trim();
    const cwd = String(args.cwd ?? '').trim();
    if (!command || !cwd) throw new IpcError('invalid_request', 'cwd o command vacío o demasiado largo');
    const job = String(args.job ?? 'mock-sh');
    if (command === 'fail') {
      return { job, cwd, command, stdout: '', stderr: 'boom\n', exit_code: 1, canceled: false, timed_out: false, truncated: false, duration_ms: 1 };
    }
    return { job, cwd, command, stdout: `${command}\n`, stderr: '', exit_code: 0, canceled: false, timed_out: false, truncated: false, duration_ms: 1 };
  }

  private stopStream(): void {
    clearInterval(this.streamTimer);
    clearTimeout(this.loopTimer);
    this.streamTimer = undefined;
  }

  /** Responde con el guion a 20 Hz; con `loop` repite hasta que se interrumpa. */
  private startReply(session: string, loop: boolean): void {
    this.stopStream();
    const begin = (): void => {
      const d = this.session(session);
      let at = 0;
      this.setStatus(session, 'busy');
      this.streamTimer = setInterval(() => {
        at = Math.min(STREAM_SCRIPT.length, at + CHARS_PER_TICK);
        if (at >= STREAM_SCRIPT.length) {
          clearInterval(this.streamTimer);
          d.streaming = '';
          this.append(session, { Assistant: STREAM_SCRIPT });
          this.setStatus(session, 'idle');
          if (loop) this.loopTimer = setTimeout(begin, LOOP_PAUSE_MS);
          return;
        }
        d.streaming = STREAM_SCRIPT.slice(0, at);
        this.pushDelta(session, d.rev);
      }, STREAM_INTERVAL_MS);
    };
    this.loopTimer = setTimeout(begin, REPLY_DELAY_MS);
  }
}
