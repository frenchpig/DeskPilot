/**
 * Servicio de misiones simulado para el modo maqueta y Playwright. Reproduce las reglas del servicio
 * (`src/service.rs`, `mission_flow.rs`, `mission_actions.rs`) con avance manual: cada `advance` mueve
 * una misión un paso, de modo que las pruebas y las capturas son deterministas.
 *
 * Marcas en el objetivo de una misión nueva para provocar casos: `[permiso]` pide un permiso al
 * primer agente, `[bloqueo]` detiene la segunda tarea sin texto final y `[informe]` cierra la revisión
 * como incompleta (queda pausada con su informe).
 */
import { IpcError } from '../../lib/ipc/client.ts';
import type { MissionBoard } from '../../lib/ipc/types.ts';
import { missionAction, taskAction } from './actions.ts';
import { attentionOf, currentTasks, satisfied, stateClass, taskOutput } from './derive.ts';
import { questionKey, questionsOf, type Agent, type LiveTool, type Mission, type Pending, type Stage, type Task, type TaskBlocker, type TaskState, type Team } from './model.ts';

/** Instante base de las maquetas (el mismo que usan las demás pantallas). */
export const SIM_EPOCH = 1_791_991_960;
const STEP_SECONDS = 90;

interface Flags {
  permission: boolean;
  stall: boolean;
  incompleteReview: boolean;
}

const TEAMS: Team[] = [
  {
    id: 'team-pagos', name: 'Pagos',
    members: [
      { id: 'api', label: 'api-pagos', path: '/home/wiwo/vacio/agent-team-claude', agent: { backend: 'claude', model: 'claude-opus-5-5' } },
      { id: 'cliente', label: 'cliente-web', path: '/home/wiwo/vacio/primeros-pueblos', agent: { backend: 'codex', model: 'gpt-5.5-codex' } },
      { id: 'docs', label: 'documentación', path: '/home/wiwo/vacio/agent-control', agent: { backend: 'cursor', model: 'composer-2' } },
    ],
  },
  {
    id: 'team-infra', name: 'Infraestructura',
    members: [{ id: 'infra', label: 'infra', path: '/home/wiwo/vacio/agent-team-claude', agent: { backend: 'claude', model: 'claude-sonnet-5-5' } }],
  },
];

const COORDINATOR: Agent = { backend: 'claude', model: 'claude-opus-5-5' };

const INSTRUCTIONS: Record<string, string> = {
  api: 'Implementar el endpoint `POST /pagos` con idempotencia por `request_id` y pruebas de contrato.',
  cliente: 'Adaptar el cliente web al contrato nuevo de pagos y mostrar los errores del servicio.',
  docs: 'Documentar el contrato de pagos y los códigos de error en `docs/pagos.md`.',
  infra: 'Preparar la migración de la base de datos con una copia previa y un plan de vuelta atrás.',
};

const LIVE: LiveTool[] = [
  { at: SIM_EPOCH - 40, label: 'leyendo src/pagos/contrato.rs' },
  { at: SIM_EPOCH - 12, label: 'ejecutando cargo test pagos::' },
];

export class MissionsSim {
  teams: Team[] = structuredClone(TEAMS);
  missions = new Map<string, Mission>();
  now = SIM_EPOCH - 4 * 3600;
  revision = 100;
  private flags = new Map<string, Flags>();
  private pendings = new Map<string, Pending[]>();
  private working = new Map<string, Set<string>>();
  private seen = new Map<string, string>();
  private counter = 0;
  /** Misión que sigue la vista (`sync_select_mission`). */
  selected: string | null = null;
  /** Se invoca tras cada cambio con el tablero ya construido. */
  onChange: (board: MissionBoard) => void = () => {};

  constructor() {
    this.seed();
  }

  private id(prefix: string): string {
    this.counter += 1;
    return `${prefix}${this.counter}`;
  }

  /** Estado inicial de la maqueta: una misión en cada situación que la vista sabe mostrar. */
  private seed(): void {
    const run = (objective: string, team: string, flags: Partial<Flags>, steps: number, approve = false): Mission => {
      const m = this.create(team, COORDINATOR, objective, flags);
      for (let i = 0; i < steps; i++) {
        this.advance(m.id);
        if (approve && m.stage === 'approval') this.approveNow(m);
      }
      return m;
    };
    run('Integrar el contrato de pagos entre la API y el cliente web', 'team-pagos', { permission: true }, 6, true);
    run('Migrar la base de datos a la versión 4 sin cortes', 'team-infra', {}, 3);
    run('Auditar dependencias y permisos de los agentes', 'team-pagos', { stall: true }, 8, true);
    run('Documentar la API pública de pagos', 'team-pagos', {}, 40, true);
    run('Pulir el instalador y el actualizador', 'team-infra', { incompleteReview: true }, 14, true);
    this.now = SIM_EPOCH;
  }

  private tick(): number {
    this.now += STEP_SECONDS;
    return this.now;
  }

  private bump(m: Mission): void {
    this.revision += 1;
    m.revision = this.revision;
    m.updated_at = this.now;
  }

  private log(m: Mission, taskId: string | null, event: Record<string, unknown>): void {
    m.events.push({ seq: m.events.length, at: this.now, task_id: taskId, ...event } as Mission['events'][number]);
  }

  private setStage(m: Mission, stage: Stage): void {
    m.stage = stage;
    m.stage_log.push({ stage, at: this.now });
    this.log(m, null, { kind: 'stage', stage });
  }

  private newTask(m: Mission, member: string, stage: Stage, instruction: string, deps: string[] = []): Task {
    const t: Task = {
      id: this.id('t'), member_id: member, status: { state: 'submitted' }, stage, instruction, dependencies: deps, artifacts: [], messages: [],
      session_id: this.id('s'), provider_session: null, error: null, input_tokens: null, output_tokens: null, cost_usd: null,
      started_at: null, finished_at: null, duration_ms: 0, turns: 0, block: null, blocked_at: null, resolution: null,
    };
    m.tasks.push(t);
    return t;
  }

  private setState(m: Mission, t: Task, state: TaskState): void {
    t.status.state = state;
    if (state === 'working') [t.started_at, t.finished_at] = [this.now, null];
    if (['completed', 'failed', 'canceled', 'rejected'].includes(state)) t.finished_at = this.now;
    this.log(m, t.id, { kind: 'task_state', state });
    this.working.get(m.id)?.[state === 'working' ? 'add' : 'delete'](t.id);
  }

  private finish(m: Mission, t: Task, text: string): void {
    this.setState(m, t, 'completed');
    t.provider_session = `provider-${t.id}`;
    t.input_tokens = 12_400 + t.turns * 900;
    t.output_tokens = 3_100;
    t.cost_usd = 0.42;
    t.duration_ms = 94_000;
    t.turns = 3;
    t.artifacts = [{ id: `a-${t.id}`, name: 'resultado.md', parts: [{ kind: 'text', text }] }];
    t.messages.push({ role: 'agent', parts: [{ kind: 'text', text: `Listo: ${text.split('\n')[0]}` }] });
    t.block = null;
    t.error = null;
  }

  /**
   * Crea una misión en reparto con el coordinador trabajando.
   *
   * @param teamId equipo existente.
   * @param coordinator agente coordinador.
   * @param objective objetivo (admite las marcas de la cabecera del módulo).
   */
  create(teamId: string, coordinator: Agent, objective: string, flags?: Partial<Flags>): Mission {
    const team = this.teams.find((t) => t.id === teamId);
    if (!team) throw new IpcError('not_found', 'equipo desconocido');
    const m: Mission = {
      id: this.id('m'), team: structuredClone(team), coordinator, objective, stage: 'routing', paused: false, canceled: false, version: 0, fingerprint: '',
      plan: '', approval: null, tasks: [], messages: [], report: null, created_at: this.now, events: [], stage_log: [{ stage: 'routing', at: this.now }],
      revision: 0, updated_at: this.now,
    };
    this.missions.set(m.id, m);
    this.working.set(m.id, new Set());
    this.pendings.set(m.id, []);
    this.flags.set(m.id, {
      permission: flags?.permission ?? objective.includes('[permiso]'),
      stall: flags?.stall ?? objective.includes('[bloqueo]'),
      incompleteReview: flags?.incompleteReview ?? objective.includes('[informe]'),
    });
    this.log(m, null, { kind: 'created' });
    this.setState(m, this.newTask(m, 'coordinator', 'routing', 'Repartir el objetivo entre los miembros'), 'working');
    this.bump(m);
    return m;
  }

  /** Pendientes de la misión (permisos y preguntas). */
  pending(id: string): Pending[] {
    return this.pendings.get(id) ?? [];
  }

  private activeIds(id: string): string[] {
    return [...(this.working.get(id) ?? [])];
  }

  /**
   * Mueve una misión un paso (como un turno de agente que termina).
   *
   * @param id misión.
   * @returns `false` si no había nada que avanzar.
   */
  advance(id: string): boolean {
    const m = this.missions.get(id);
    if (!m || m.canceled) return false;
    this.tick();
    const moved = this.step(m);
    if (moved) this.bump(m);
    return moved;
  }

  private step(m: Mission): boolean {
    switch (m.stage) {
      case 'routing': return this.stepRouting(m);
      case 'planning': return this.stepPlanning(m);
      case 'consolidating': return this.stepConsolidating(m);
      case 'executing': return m.paused ? false : this.stepExecuting(m);
      case 'reviewing': return m.paused ? false : this.stepReviewing(m);
      default: return false;
    }
  }

  private current(m: Mission, stage: Stage): Task[] {
    return m.tasks.filter((t) => t.stage === stage);
  }

  private stepRouting(m: Mission): boolean {
    const t = this.current(m, 'routing')[0];
    this.finish(m, t, 'Reparto: cada miembro recibe el contrato de pagos en su carpeta.');
    this.setStage(m, 'planning');
    for (const member of m.team.members) this.setState(m, this.newTask(m, member.id, 'planning', `Proponer un plan para: ${m.objective}`), 'working');
    return true;
  }

  private stepPlanning(m: Mission): boolean {
    for (const t of this.current(m, 'planning')) if (t.status.state === 'working') this.finish(m, t, `Plan de ${t.member_id}: ${INSTRUCTIONS[t.member_id] ?? 'Trabajo asignado.'}`);
    this.setStage(m, 'consolidating');
    this.setState(m, this.newTask(m, 'coordinator', 'consolidating', 'Consolidar los planes en uno solo'), 'working');
    return true;
  }

  private stepConsolidating(m: Mission): boolean {
    const t = this.current(m, 'consolidating')[0];
    this.finish(m, t, 'Plan conjunto consolidado.');
    const executing: Task[] = [];
    for (const member of m.team.members) {
      const deps = member.id === 'cliente' && executing[0] ? [executing[0].id] : [];
      executing.push(this.newTask(m, member.id, 'executing', INSTRUCTIONS[member.id] ?? 'Trabajo asignado.', deps));
    }
    m.version += 1;
    m.plan = `# Plan v${m.version}\n\n${m.objective}\n\n## Orden\n\n${m.team.members.map((x, i) => `${i + 1}. **${x.label}**: ${INSTRUCTIONS[x.id] ?? 'Trabajo asignado.'}`).join('\n')}\n\n## Riesgos\n\n- El contrato cambia: el cliente espera a la API.\n- Las pruebas de contrato deben pasar antes de cerrar.`;
    m.fingerprint = `fp-${m.id}-v${m.version}`;
    this.setStage(m, 'approval');
    return true;
  }

  /**
   * Bloqueo que informaría el servicio con `task_blocker_v1`: la dependencia detenida de una tarea en cola.
   *
   * @param m misión.
   * @param t tarea a comprobar.
   * @returns el bloqueo, o `null` si la tarea no espera a una dependencia detenida.
   */
  private blockerOf(m: Mission, t: Task): TaskBlocker | null {
    if (t.status.state !== 'submitted' || t.stage !== m.stage) return null;
    const stuck = (d: Task): boolean => !satisfied(d) && ['needs-human', 'failed', 'off'].includes(stateClass(d.status.state));
    const dep = t.dependencies.map((id) => m.tasks.find((x) => x.id === id)).find((d): d is Task => d !== undefined && stuck(d));
    if (!dep) return null;
    const label = m.team.members.find((x) => x.id === dep.member_id)?.label ?? dep.member_id;
    return { kind: 'dependency', task_id: dep.id, member_id: dep.member_id, label, state: dep.status.state };
  }

  private ready(m: Mission): Task | undefined {
    const tasks = this.current(m, 'executing');
    return tasks.find((t) => t.status.state === 'submitted' && t.dependencies.every((d) => m.tasks.find((x) => x.id === d && satisfied(x))));
  }

  private stepExecuting(m: Mission): boolean {
    const flags = this.flags.get(m.id) as Flags;
    const tasks = this.current(m, 'executing');
    const running = tasks.find((t) => t.status.state === 'working');
    if (running) return this.completeRunning(m, running, flags);
    if (tasks.some((t) => ['input-required', 'auth-required', 'failed'].includes(t.status.state) && !t.resolution)) return false;
    const next = this.ready(m);
    if (next) {
      this.startTask(m, next, flags, tasks.indexOf(next));
      return true;
    }
    if (tasks.length > 0 && tasks.every(satisfied)) {
      this.setStage(m, 'reviewing');
      this.setState(m, this.newTask(m, 'coordinator', 'reviewing', 'Revisar los resultados y escribir el informe'), 'working');
      return true;
    }
    return false;
  }

  private startTask(m: Mission, t: Task, flags: Flags, index: number): void {
    this.setState(m, t, 'working');
    if (flags.permission && index === 0 && !t.block) {
      this.setState(m, t, 'auth-required');
      t.block = { kind: 'permission', tool: 'Bash' };
      t.blocked_at = this.now;
      this.pendings.set(m.id, [
        ...this.pending(m.id),
        { task_id: t.id, request_id: `req-${t.id}`, question: false, tool: 'Bash', input: { command: 'cargo test --workspace -- pagos', description: 'Ejecutar las pruebas del contrato' } },
      ]);
      this.log(m, t.id, { kind: 'permission', tool: 'Bash', question: false });
      flags.permission = false;
    }
  }

  private completeRunning(m: Mission, t: Task, flags: Flags): boolean {
    if (flags.stall && this.current(m, 'executing').indexOf(t) === 0 && this.current(m, 'executing').length > 1) {
      this.setState(m, t, 'input-required');
      t.block = { kind: 'empty_output', stop_reason: 'end_turn', last_tool: 'Edit src/pagos/contrato.rs' };
      t.error = 'el turno terminó sin texto final (motivo: end_turn)';
      t.blocked_at = this.now;
      t.provider_session = `provider-${t.id}`;
      this.log(m, t.id, { kind: 'error', text: t.error });
      flags.stall = false;
      return true;
    }
    this.finish(m, t, `Resultado de ${t.member_id}: ${t.instruction}\n\nSe añadieron pruebas y pasan.`);
    return true;
  }

  private stepReviewing(m: Mission): boolean {
    const flags = this.flags.get(m.id) as Flags;
    const t = this.current(m, 'reviewing').find((x) => x.status.state === 'working');
    if (!t) return false;
    if (flags.incompleteReview) {
      this.finish(m, t, 'Informe parcial: falta cubrir el actualizador en Windows.');
      m.report = 'Informe parcial: el instalador pasa las pruebas; falta cubrir el actualizador en Windows antes de cerrar.';
      m.paused = true;
      this.log(m, null, { kind: 'note', text: `pausada: ${m.report}` });
      flags.incompleteReview = false;
      return true;
    }
    this.finish(m, t, 'Informe conjunto: todo pasó y los contratos coinciden.');
    m.report = 'Informe conjunto: las pruebas de contrato pasan, la API y el cliente coinciden y la documentación está al día.';
    this.setStage(m, 'done');
    return true;
  }

  private approveNow(m: Mission): void {
    m.approval = { version: m.version, fingerprint: m.fingerprint, at: this.now };
    this.setStage(m, 'executing');
    this.bump(m);
  }

  private mission(id: unknown): Mission {
    const m = typeof id === 'string' ? this.missions.get(id) : undefined;
    if (!m) throw new IpcError('remote', 'misión desconocida');
    return m;
  }

  private need(av: { allowed: boolean; why: string }): void {
    if (!av.allowed) throw new IpcError('remote', av.why);
  }

  private taskOf(m: Mission, id: unknown): Task {
    const t = m.tasks.find((x) => x.id === id);
    if (!t) throw new IpcError('remote', 'tarea desconocida');
    return t;
  }

  /**
   * Atiende un comando de equipos o misiones como lo haría el servicio.
   *
   * @param cmd nombre del comando IPC.
   * @param args argumentos.
   * @returns la respuesta, o `undefined` si el comando no es de misiones (lo atiende otro).
   * @throws IpcError con el motivo del servicio.
   */
  handle(cmd: string, args: Record<string, unknown>): unknown {
    if (cmd === 'team_list') return structuredClone(this.teams);
    if (cmd === 'team_put') return this.putTeam(args.team);
    if (cmd === 'mission_start') return this.start(args);
    if (cmd === 'mission_board') return this.board(typeof args.mission_id === 'string' ? args.mission_id : null);
    if (cmd === 'sync_select_mission') {
      this.selected = typeof args.mission === 'string' ? args.mission : null;
      return undefined;
    }
    if (cmd === 'mission_list') return [...this.missions.values()].map((m) => ({ id: m.id, team: m.team.name, objective: m.objective, stage: m.stage, paused: m.paused, canceled: m.canceled, version: m.version }));
    if (cmd === 'mission_get') {
      const m = this.mission(args.mission_id);
      return { mission: m, pending: this.pending(m.id), revision: this.revision };
    }
    if (cmd === 'mission_artifact') return this.artifact(args);
    if (cmd.startsWith('mission_')) return this.mutate(cmd, args);
    return undefined;
  }

  private putTeam(value: unknown): Team {
    const team = value as Team;
    if (!team?.id || !team.name?.trim() || !Array.isArray(team.members) || team.members.length === 0) throw new IpcError('remote', 'equipo: id, nombre y al menos un miembro requeridos');
    for (const member of team.members) {
      if (!['claude', 'codex', 'cursor'].includes(member.agent.backend) || !member.agent.model.trim()) throw new IpcError('remote', 'elige proveedor (claude/codex/cursor) y modelo explícitos');
      if (!member.path.startsWith('/') && !member.path.startsWith('~/')) throw new IpcError('remote', 'usa una ruta absoluta o ~/ para el proyecto');
    }
    this.teams = [...this.teams.filter((t) => t.id !== team.id), structuredClone(team)];
    this.emit();
    return team;
  }

  private start(args: Record<string, unknown>): { mission_id: string } {
    const requestId = String(args.request_id ?? '');
    const prior = this.seen.get(requestId);
    if (prior) return { mission_id: prior };
    const objective = String(args.objective ?? '').trim();
    if (!objective) throw new IpcError('remote', 'falta objective');
    const m = this.create(String(args.team_id), args.coordinator as Agent, objective);
    this.seen.set(requestId, m.id);
    this.emit();
    return { mission_id: m.id };
  }

  private artifact(args: Record<string, unknown>): unknown {
    const m = this.mission(args.mission_id);
    const found = m.tasks.flatMap((t) => t.artifacts).find((a) => a.id === args.artifact_id);
    if (!found) throw new IpcError('remote', 'artefacto desconocido');
    return found;
  }

  private mutate(cmd: string, args: Record<string, unknown>): unknown {
    if (cmd === 'mission_answer') return this.answer(args);
    const m = this.mission(args.mission_id);
    const busy = this.activeIds(m.id).length > 0;
    this.tick();
    switch (cmd) {
      case 'mission_approve': return this.approve(m, args, busy);
      case 'mission_pause': if (!m.paused) { this.need(missionAction(m, 'pause', busy)); m.paused = true; this.log(m, null, { kind: 'note', text: 'pausada' }); } break;
      case 'mission_resume': if (m.paused || m.canceled) { this.need(missionAction(m, 'resume', busy)); m.paused = false; this.log(m, null, { kind: 'note', text: 'reanudada' }); } break;
      case 'mission_cancel': this.need(missionAction(m, 'cancel', busy)); this.cancel(m); break;
      case 'mission_message': this.message(m, args, busy); break;
      case 'mission_accept': this.need(missionAction(m, 'accept', busy)); this.setStage(m, 'done'); break;
      case 'mission_followup': this.followup(m, args); break;
      case 'mission_retry': this.retry(m, args); break;
      case 'mission_resolve': this.resolve(m, args); break;
      default: throw new IpcError('remote', `operación desconocida: ${cmd}`);
    }
    this.bump(m);
    this.emit();
    return { mission_id: m.id, stage: m.stage, paused: m.paused };
  }

  private approve(m: Mission, args: Record<string, unknown>, busy: boolean): unknown {
    this.need(missionAction(m, 'approve', busy));
    if (args.version !== m.version || args.fingerprint !== m.fingerprint) throw new IpcError('remote', 'el plan cambió o la misión no espera aprobación');
    this.approveNow(m);
    this.emit();
    return { mission_id: m.id, stage: m.stage, paused: m.paused };
  }

  private cancel(m: Mission): void {
    m.canceled = true;
    for (const t of currentTasks(m)) if (!['completed', 'failed', 'canceled'].includes(t.status.state)) this.setState(m, t, 'canceled');
    this.pendings.set(m.id, []);
    this.log(m, null, { kind: 'note', text: 'misión cancelada' });
  }

  private message(m: Mission, args: Record<string, unknown>, busy: boolean): void {
    this.need(missionAction(m, 'message', busy));
    const text = String(args.text ?? '').trim();
    if (!text) throw new IpcError('remote', 'falta text');
    for (const t of currentTasks(m)) if (!satisfied(t) && t.status.state !== 'canceled') this.setState(m, t, 'canceled');
    for (const t of m.tasks) if (t.stage !== 'done') t.stage = 'done';
    m.messages.push({ role: 'user', parts: [{ kind: 'text', text }] });
    m.paused = false;
    this.log(m, null, { kind: 'note', text: `cambios pedidos: ${text}` });
    this.setStage(m, 'routing');
    this.setState(m, this.newTask(m, 'coordinator', 'routing', `Replanificar con: ${text}`), 'working');
  }

  private followup(m: Mission, args: Record<string, unknown>): void {
    this.need(missionAction(m, 'followup', false));
    const text = String(args.text ?? '').trim();
    if (!text) throw new IpcError('remote', 'indicación vacía');
    this.setState(m, this.newTask(m, 'coordinator', 'reviewing', `Indicación de la persona: ${text}`), 'working');
    m.paused = false;
    this.log(m, null, { kind: 'note', text: `indicación al coordinador: ${text}` });
  }

  private retry(m: Mission, args: Record<string, unknown>): void {
    const t = this.taskOf(m, args.task_id);
    this.need(taskAction(m, t, 'retry', this.activeIds(m.id).includes(t.id)));
    if (args.reconciled !== true) throw new IpcError('remote', 'confirma que revisaste los cambios antes de reintentar');
    t.block = null;
    t.error = null;
    t.blocked_at = null;
    if (typeof args.text === 'string' && args.text) t.instruction = `${t.instruction}\n\nIndicaciones: ${args.text}`;
    const agent = args.agent as Agent | null;
    const member = m.team.members.find((x) => x.id === t.member_id);
    if (agent && member) member.agent = agent;
    this.setState(m, t, 'submitted');
  }

  private resolve(m: Mission, args: Record<string, unknown>): void {
    const t = this.taskOf(m, args.task_id);
    this.need(taskAction(m, t, args.outcome === 'skipped' ? 'skip' : 'resolve', this.activeIds(m.id).includes(t.id)));
    if (args.confirm !== t.id) throw new IpcError('remote', 'confirma con el id de la tarea');
    const outcome = args.outcome === 'skipped' ? 'skipped' : 'completed';
    const summary = String(args.summary ?? '').trim();
    if (!summary) throw new IpcError('remote', 'escribe un resumen de lo que comprobaste');
    t.resolution = { outcome, summary, at: this.now };
    if (outcome === 'completed') t.artifacts.push({ id: this.id('a'), name: 'resumen-manual', parts: [{ kind: 'text', text: summary }] });
    this.setState(m, t, outcome === 'completed' ? 'completed' : 'canceled');
    t.block = null;
    t.error = null;
    t.blocked_at = null;
    this.log(m, t.id, { kind: 'resolved', outcome, summary: t.resolution.summary });
  }

  private answer(args: Record<string, unknown>): unknown {
    const m = this.mission(args.mission_id);
    const list = this.pending(m.id);
    const p = list.find((x) => x.request_id === args.request_id && x.task_id === args.task_id);
    if (!p) throw new IpcError('remote', 'permiso vencido');
    if (p.question) {
      const given = (args.answer as { answers?: Record<string, string> } | null)?.answers ?? {};
      if (questionsOf(p).some((q) => !given[questionKey(q)]?.trim())) throw new IpcError('remote', 'responde todas las preguntas antes de enviar');
    }
    this.tick();
    const t = this.taskOf(m, p.task_id);
    this.pendings.set(m.id, list.filter((x) => x !== p));
    if (p.question || args.allow === true) {
      this.setState(m, t, 'working');
      t.block = null;
    } else {
      this.setState(m, t, 'failed');
      t.error = String(args.reason ?? 'denegado por el usuario');
    }
    this.bump(m);
    this.emit();
    return { answered: true };
  }

  /** Añade una pregunta pendiente a la primera tarea en marcha de una misión (para las pruebas). */
  askQuestion(id: string): void {
    const m = this.mission(id);
    const t = currentTasks(m).find((x) => stateClass(x.status.state) === 'active');
    if (!t) throw new IpcError('remote', 'no hay una tarea en marcha');
    this.setState(m, t, 'input-required');
    t.block = { kind: 'question' };
    this.pendings.set(m.id, [
      ...this.pending(m.id),
      { task_id: t.id, request_id: `ask-${t.id}`, question: true, tool: 'AskUserQuestion', input: { questions: [{ question: '¿Qué política de reintentos usamos?', header: 'Reintentos', multiSelect: false, options: [{ label: 'Exponencial' }, { label: 'Fija' }] }, { question: '¿Cuántos reintentos como máximo?', multiSelect: false, options: [] }] } },
    ]);
    this.bump(m);
    this.emit();
  }

  /**
   * Tablero tal como lo emite el servicio.
   *
   * @param openId misión abierta, o `null` para solo el resumen.
   */
  board(openId: string | null = this.selected): MissionBoard {
    const overview = [...this.missions.values()].map((m) => {
      const current = currentTasks(m);
      return {
        id: m.id, team: m.team.name, objective: m.objective, stage: m.stage, paused: m.paused, canceled: m.canceled, version: m.version,
        done: current.filter(satisfied).length, total: current.length, cost_usd: m.tasks.reduce((s, t) => s + (t.cost_usd ?? 0), 0),
        updated_at: Math.max(m.updated_at, m.created_at), attention: attentionOf(m),
      };
    });
    const missions = [...this.missions.values()].map((m) => ({ id: m.id, title: m.objective, state: summaryState(m), updated_at: m.updated_at }));
    const board: MissionBoard = { revision: this.revision, activity: this.revision, missions, overview };
    const open = openId ? this.missions.get(openId) : undefined;
    if (open) {
      const snapshot = structuredClone(open);
      for (const t of snapshot.tasks) {
        const blocker = this.blockerOf(open, t);
        if (blocker) t.blocked_by = blocker;
      }
      board.mission = snapshot as unknown as NonNullable<MissionBoard['mission']>;
      board.pending = structuredClone(this.pending(open.id)) as unknown as NonNullable<MissionBoard['pending']>;
      board.active = this.activeIds(open.id);
      board.live = Object.fromEntries(this.activeIds(open.id).map((id) => [id, LIVE])) as unknown as NonNullable<MissionBoard['live']>;
    }
    return board;
  }

  private emit(): void {
    this.onChange(this.board());
  }

  /** Avanza una misión y publica el tablero (lo usan las pruebas desde la consola del navegador). */
  advanceAndPublish(id: string): boolean {
    const moved = this.advance(id);
    if (moved) this.emit();
    return moved;
  }

  /** Texto final de una tarea (atajo para las pruebas). */
  outputOf(id: string, taskId: string): string {
    const t = this.mission(id).tasks.find((x) => x.id === taskId);
    return t ? taskOutput(t) : '';
  }
}

function summaryState(m: Mission): string {
  if (m.canceled) return 'failed';
  if (m.paused) return 'paused';
  if (m.stage === 'done') return 'done';
  return m.stage === 'executing' || m.stage === 'reviewing' ? 'executing' : 'planning';
}
