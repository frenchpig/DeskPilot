/**
 * Estado y acciones de la vista de misiones. El tablero llega por el canal de sincronización
 * (`missions` store); las órdenes viajan por `mission_*` y siempre de una en una, como en la TUI.
 */
import { newRequestId, toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { MissionBoard } from '../../lib/ipc/types.ts';
import { goToView } from '../../lib/stores/nav.ts';
import { connection, rt, sessions } from '../../lib/stores/index.ts';
import type { AgentKind } from '../../lib/types.ts';
import { missionAction, taskAction, type Action, type Availability } from './actions.ts';
import { stuckTasks } from './derive.ts';
import {
  BACKENDS, parseActive, parseLive, parseMission, parsePending, parseRows, parseTeams, questionKey, questionsOf,
  type Agent, type LiveTool, type Mission, type Pending, type Row, type Task, type Team,
} from './model.ts';

export type Page =
  | { kind: 'summary' }
  | { kind: 'mission'; id: string }
  | { kind: 'teams' }
  | { kind: 'team-edit'; team: Team; isNew: boolean }
  | { kind: 'new-mission'; teamId: string | null };

/** Qué muestra el panel derecho de una misión. */
export type Side = 'feed' | 'task' | 'plan' | 'artifact';

/** Proyecto registrado, para elegir carpeta de un miembro. */
export interface ProjectOption {
  name: string;
  path: string;
}

/** Opciones de un reintento. */
export interface RetryOptions {
  text?: string;
  fresh?: boolean;
  agent?: Agent;
}

const OUTCOME_UNKNOWN = 'No se sabe si el servicio recibió la orden: revisa el estado y repítela si hace falta.';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * Conserva el valor anterior si el nuevo es idéntico (datos JSON), para que `$state.raw` no avise a quien
 * lo lee cuando el tablero llega sin cambios.
 *
 * @param current valor ya guardado.
 * @param next valor recién interpretado.
 */
export function keepIfSame<T>(current: T, next: T): T {
  return JSON.stringify(current) === JSON.stringify(next) ? current : next;
}

/**
 * Mensaje legible de un fallo de IPC.
 *
 * @param e valor lanzado.
 */
export function failureText(e: unknown): string {
  const error = toIpcError(e);
  return error.code === 'outcome_unknown' ? OUTCOME_UNKNOWN : error.message;
}

export class MissionsController {
  page = $state.raw<Page>({ kind: 'summary' });
  rows = $state.raw<Row[]>([]);
  /** Misión abierta, tal como la entregó el tablero. */
  detail = $state.raw<Mission | null>(null);
  pending = $state.raw<Pending[]>([]);
  active = $state.raw<string[]>([]);
  live = $state.raw<Record<string, LiveTool[]>>({});
  teams = $state.raw<Team[] | null>(null);
  teamsError = $state<string | null>(null);
  projects = $state.raw<ProjectOption[]>([]);

  busy = $state(false);
  error = $state<string | null>(null);
  notice = $state<string | null>(null);

  side = $state<Side>('feed');
  /** Artefacto abierto en el panel lateral. */
  artifact = $state.raw<{ id: string; name: string } | null>(null);
  tools = $state(false);
  taskId = $state<string | null>(null);
  card = $state(0);
  /** Solo se pidió el tablero una vez que llegó algo (distingue «cargando» de «sin misiones»). */
  loaded = $state(false);

  private requestKey: string | null = null;

  /** Id de la misión abierta, si la hay. */
  get openId(): string | null {
    return this.page.kind === 'mission' ? this.page.id : null;
  }

  /** Tarea a la que se aplican las acciones: la elegida o, si no, la primera detenida. */
  get actingTaskId(): string | null {
    if (this.taskId) return this.taskId;
    return this.detail ? (stuckTasks(this.detail)[0]?.id ?? null) : null;
  }

  get selectedTask(): Task | null {
    return this.detail?.tasks.find((t) => t.id === this.taskId) ?? null;
  }

  /** El servicio anuncia que sabe aceptar o continuar una revisión pausada (capacidad `followup`). */
  get followupSupported(): boolean {
    return connection.status.features.includes('followup');
  }

  /**
   * Incorpora un tablero del canal de sincronización o de `mission_board`.
   *
   * @param board tablero recibido.
   */
  absorb(board: MissionBoard): void {
    this.rows = keepIfSame(this.rows, parseRows(board.overview));
    this.loaded = true;
    const id = this.openId;
    if (!id) return;
    const mission = parseMission(board.mission);
    if (mission && mission.id === id) {
      this.detail = keepIfSame(this.detail, mission);
    } else if (!board.mission_unchanged && !this.detail) {
      return;
    }
    if (this.detail && this.detail.id === id) {
      this.pending = keepIfSame(this.pending, parsePending(board.pending));
      this.active = keepIfSame(this.active, parseActive(board.active));
      this.live = keepIfSame(this.live, parseLive(board.live));
      if (this.card >= this.pending.length) this.card = 0;
      if (this.taskId && !this.detail.tasks.some((t) => t.id === this.taskId)) this.taskId = null;
    }
  }

  private ipc(): IpcClient {
    return rt().ipc;
  }

  private clearDetail(): void {
    this.detail = null;
    this.pending = [];
    this.active = [];
    this.live = {};
    this.taskId = null;
    this.card = 0;
    this.side = 'feed';
    this.artifact = null;
  }

  /** Elige una tarea y muestra su detalle en el panel lateral. */
  selectTask(id: string): void {
    this.taskId = id;
    this.artifact = null;
    this.side = 'task';
  }

  /** Abre un artefacto de la tarea elegida en el panel lateral. */
  openArtifact(id: string, name: string): void {
    this.artifact = { id, name };
    this.side = 'artifact';
  }

  /** Vuelve del detalle o del plan al registro de eventos. */
  showFeed(): void {
    this.side = 'feed';
    this.artifact = null;
  }

  private async follow(id: string | null): Promise<void> {
    try {
      await this.ipc().call('sync_select_mission', { mission: id });
    } catch (e) {
      this.error = failureText(e);
    }
  }

  /** Pide el tablero puntual de la misión abierta (la espera larga del núcleo lo repite al cambiar). */
  async refresh(): Promise<void> {
    try {
      this.absorb(await this.ipc().call('mission_board', { mission_id: this.openId }));
    } catch (e) {
      this.error = failureText(e);
    }
  }

  /** Abre una misión: el núcleo empieza a seguirla y se pide su detalle de inmediato. */
  async open(id: string): Promise<void> {
    this.clearDetail();
    this.error = null;
    this.notice = null;
    this.page = { kind: 'mission', id };
    await this.follow(id);
    await this.refresh();
  }

  /** Vuelve al resumen y deja de seguir la misión. */
  async summary(): Promise<void> {
    const was = this.openId;
    this.page = { kind: 'summary' };
    this.clearDetail();
    this.error = null;
    if (was) await this.follow(null);
  }

  /** Al salir de la vista: deja de pedir el detalle de la misión. */
  async leave(): Promise<void> {
    if (this.openId) await this.follow(null);
    this.page = { kind: 'summary' };
    this.clearDetail();
  }

  async showTeams(): Promise<void> {
    this.page = { kind: 'teams' };
    this.error = null;
    await Promise.all([this.loadTeams(), this.loadProjects()]);
  }

  /** Abre el formulario de misión nueva con `teamId` preelegido. */
  async newMission(teamId: string | null = null): Promise<void> {
    this.page = { kind: 'new-mission', teamId };
    this.error = null;
    this.requestKey = null;
    await Promise.all([this.loadTeams(), this.loadProjects()]);
  }

  /** Abre el editor de equipo con una copia editable (o un equipo nuevo). */
  async editTeam(team: Team | null): Promise<void> {
    this.error = null;
    await this.loadProjects();
    this.page = team
      ? { kind: 'team-edit', team: structuredClone($state.snapshot(team)), isNew: false }
      : { kind: 'team-edit', team: blankTeam(), isNew: true };
  }

  async loadTeams(): Promise<void> {
    try {
      this.teams = parseTeams(await this.ipc().call('team_list'));
      this.teamsError = null;
    } catch (e) {
      this.teamsError = failureText(e);
    }
  }

  /** Proyectos registrados (`projects_get`); sin ellos el formulario admite la ruta escrita. */
  async loadProjects(): Promise<void> {
    try {
      const doc = (await this.ipc().call('projects_get')) as { projects?: unknown };
      const list = Array.isArray(doc.projects) ? doc.projects : [];
      this.projects = list.filter(isObject).map((p) => ({ name: String(p.name ?? p.path ?? ''), path: String(p.path ?? '') })).filter((p) => p.path !== '');
    } catch {
      this.projects = [];
    }
  }

  /** Modelos conocidos de un agente, por las sesiones abiertas (para sugerir en los formularios). */
  modelsFor(backend: string): string[] {
    const found = new Set<string>();
    for (const s of sessions.list) {
      const model = sessions.meta[s.id]?.model;
      if (s.agent === (backend as AgentKind) && model) found.add(model);
    }
    return [...found].sort();
  }

  /**
   * Ejecuta una orden al servicio de una en una; los errores quedan en `error`.
   *
   * @param order función que llama al servicio.
   * @returns `true` si el servicio la aceptó.
   */
  async run(order: () => Promise<unknown>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = null;
    this.notice = null;
    try {
      await order();
      return true;
    } catch (e) {
      this.error = failureText(e);
      return false;
    } finally {
      this.busy = false;
      if (this.openId) await this.refresh();
    }
  }

  /** Disponibilidad de una acción de misión sobre la abierta. */
  can(action: Action): Availability {
    return this.detail ? missionAction(this.detail, action, this.active.length > 0) : { allowed: false, why: 'la misión aún no llegó del servicio' };
  }

  /** Disponibilidad de una acción de tarea. */
  canTask(task: Task, action: Action): Availability {
    return this.detail ? taskAction(this.detail, task, action, this.active.includes(task.id)) : { allowed: false, why: 'la misión aún no llegó del servicio' };
  }

  async approve(): Promise<boolean> {
    const m = this.detail;
    if (!m || !this.can('approve').allowed) return false;
    return this.run(() => this.ipc().call('mission_approve', { mission_id: m.id, version: m.version, fingerprint: m.fingerprint }));
  }

  async pause(): Promise<boolean> {
    const id = this.openId;
    return id ? this.run(() => this.ipc().call('mission_pause', { mission_id: id })) : false;
  }

  async resume(): Promise<boolean> {
    const id = this.openId;
    return id ? this.run(() => this.ipc().call('mission_resume', { mission_id: id })) : false;
  }

  async cancel(): Promise<boolean> {
    const id = this.openId;
    return id ? this.run(() => this.ipc().call('mission_cancel', { mission_id: id })) : false;
  }

  /** Pide cambios al coordinador (replanifica). */
  async message(text: string): Promise<boolean> {
    const id = this.openId;
    const clean = text.trim();
    return id && clean ? this.run(() => this.ipc().call('mission_message', { mission_id: id, text: clean })) : false;
  }

  /** Acepta el informe de revisión y cierra la misión (feature `followup`). */
  async accept(): Promise<boolean> {
    const id = this.openId;
    return id ? this.run(() => this.ipc().call('mission_accept', { mission_id: id })) : false;
  }

  /** Indicación al coordinador sin replanificar (feature `followup`). */
  async followup(text: string): Promise<boolean> {
    const id = this.openId;
    const clean = text.trim();
    return id && clean ? this.run(() => this.ipc().call('mission_followup', { mission_id: id, text: clean })) : false;
  }

  async allow(p: Pending, allow: boolean, reason?: string): Promise<boolean> {
    const id = this.openId;
    if (!id) return false;
    const why = reason?.trim() || null;
    return this.run(() => this.ipc().call('mission_answer', { mission_id: id, task_id: p.task_id, request_id: p.request_id, allow, reason: why, answer: null }));
  }

  /**
   * Responde las preguntas de una tarjeta.
   *
   * @param p tarjeta de pregunta.
   * @param answers una respuesta por pregunta, en el orden de la tarjeta.
   */
  async answer(p: Pending, answers: string[]): Promise<boolean> {
    const id = this.openId;
    if (!id) return false;
    const map: Record<string, string> = {};
    questionsOf(p).forEach((q, i) => (map[questionKey(q)] = answers[i] ?? ''));
    return this.run(() => this.ipc().call('mission_answer', { mission_id: id, task_id: p.task_id, request_id: p.request_id, allow: true, reason: null, answer: { answers: map } }));
  }

  async retry(task: Task, options: RetryOptions = {}): Promise<boolean> {
    const id = this.openId;
    if (!id) return false;
    return this.run(() =>
      this.ipc().call('mission_retry', { mission_id: id, task_id: task.id, reconciled: true, text: options.text?.trim() || null, fresh: options.fresh ?? false, agent: options.agent ?? null }),
    );
  }

  async resolve(task: Task, outcome: 'completed' | 'skipped', summary: string): Promise<boolean> {
    const id = this.openId;
    const clean = summary.trim();
    if (!id || !clean) return false;
    return this.run(() => this.ipc().call('mission_resolve', { mission_id: id, task_id: task.id, outcome, summary: clean, confirm: task.id }));
  }

  /**
   * Inicia una misión con el equipo y el coordinador elegidos; con éxito la abre.
   * Repetir el envío tras un resultado desconocido reutiliza el mismo `request_id` (el servicio lo deduplica).
   */
  async start(teamId: string, coordinator: Agent, objective: string): Promise<boolean> {
    this.requestKey ??= newRequestId();
    const requestId = this.requestKey;
    let started: string | null = null;
    const ok = await this.run(async () => {
      const reply = await this.ipc().call('mission_start', { team_id: teamId, coordinator, objective: objective.trim(), request_id: requestId });
      started = isObject(reply) && typeof reply.mission_id === 'string' ? reply.mission_id : null;
    });
    if (!ok) return false;
    this.requestKey = null;
    if (started) await this.open(started);
    else await this.summary();
    return true;
  }

  /** Guarda un equipo; con éxito vuelve a la lista. */
  async saveTeam(team: Team): Promise<boolean> {
    const ok = await this.run(() => this.ipc().call('team_put', { team }));
    if (!ok) return false;
    await this.loadTeams();
    this.page = { kind: 'teams' };
    return true;
  }

  /** Abre en una pestaña la sesión del agente de una tarea y pasa al chat. */
  async openSession(task: Task): Promise<boolean> {
    const m = this.detail;
    if (!m || !this.canTask(task, 'open').allowed) return false;
    const coordinator = task.member_id === 'coordinator';
    const agent = coordinator ? m.coordinator : m.team.members.find((x) => x.id === task.member_id)?.agent;
    const cwd = coordinator ? m.team.members[0]?.path : m.team.members.find((x) => x.id === task.member_id)?.path;
    if (!agent || !cwd || !BACKENDS.includes(agent.backend as (typeof BACKENDS)[number])) return false;
    const known = new Set(sessions.list.map((s) => s.id));
    const ok = await this.run(() =>
      this.ipc().call('session_command', { request_id: newRequestId(), command: { type: 'create', data: { agent: agent.backend as AgentKind, cwd, config: null, resume: task.provider_session, options: null } } }),
    );
    if (!ok) return false;
    await goToView('chat');
    const fresh = sessions.list.find((s) => !known.has(s.id));
    if (fresh) sessions.open(fresh.id);
    return true;
  }
}

/** Equipo nuevo con un miembro vacío (el servicio valida carpeta, agente y modelo al guardar). */
export function blankTeam(): Team {
  return { id: randomId(), name: 'Equipo nuevo', members: [blankMember()] };
}

export function blankMember(): Team['members'][number] {
  return { id: randomId(), label: 'Nuevo miembro', path: '', agent: { backend: 'claude', model: '' } };
}

function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const missionsUi = new MissionsController();
