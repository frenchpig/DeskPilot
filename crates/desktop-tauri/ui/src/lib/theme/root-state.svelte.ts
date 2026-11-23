/**
 * Estado global de la sesión visible expuesto en `<html>` (`data-mood`, `data-subagents`) para que las pieles animen
 * decoración de fondo sin conocer los stores. Reutiliza `phaseOf` y `mascotState`: no duplica la lógica de fase.
 * También publica el vocabulario de estado del contrato del revamp (`data-st`, `data-conn`, `data-layout`, `data-narrow`,
 * `data-mode`, `data-tree`, `data-side`, `data-drawer`).
 */
import { chatView, type ChatLayout } from '../../features/chat/view.svelte.ts';
import { mascotState, type MascotState } from '../../features/shell/mascot.ts';
import { phaseOf, sessionPending } from '../../features/shell/phase.ts';
import { endTone, type EndTone } from '../../features/shell/session-end.ts';
import { chat, connection, interactions, sessions, settings } from '../stores/index.ts';
import type { InteractionKind, SessionStatus } from '../types.ts';

/** Lo que se publica en la raíz del documento. */
export interface RootState {
  mood: MascotState;
  subagents: number;
}

/** Sesión visible reducida a lo que la deriva. */
export interface VisibleSession {
  status: SessionStatus;
  /** Interacciones pendientes (permiso, plan o pregunta). */
  pending: number;
  /** Subagentes activos (`active_agents`). */
  agents: number;
  /** Gravedad del fin de la sesión; sin dato (servicio antiguo) cuenta como pausa, no como fallo. */
  end?: EndTone;
}

/**
 * Deriva el estado de la raíz: lo pendiente gana a «trabajando»; sin sesión, `idle` y 0 subagentes.
 *
 * @param session sesión activa, o `undefined` si no hay ninguna.
 * @param online `false` si el enlace con el servicio está caído.
 * @returns ánimo de la mascota y número de subagentes (entero >= 0).
 */
export function deriveRootState(session: VisibleSession | undefined, online: boolean): RootState {
  const phase = session ? phaseOf(session.status, session.pending) : undefined;
  const agents = session && Number.isFinite(session.agents) ? Math.max(0, Math.trunc(session.agents)) : 0;
  return { mood: mascotState(phase, online, session?.end), subagents: agents };
}

/**
 * Escribe los atributos solo si cambian (evita invalidar estilos sin necesidad).
 *
 * @param root elemento raíz (normalmente `document.documentElement`).
 * @param state estado a publicar.
 */
export function applyRootState(root: HTMLElement, state: RootState): void {
  const mood = state.mood;
  const subagents = String(state.subagents);
  if (root.dataset.mood !== mood) root.dataset.mood = mood;
  if (root.dataset.subagents !== subagents) root.dataset.subagents = subagents;
}

/** Quita los atributos publicados. */
export function clearRootState(root: HTMLElement): void {
  delete root.dataset.mood;
  delete root.dataset.subagents;
}

/** Estado de la sesión visible según el contrato del revamp (`data-st`). */
export type SessionSt = 'trabajando' | 'permiso' | 'plan' | 'pregunta' | 'vacio' | 'error' | 'terminada' | 'desconectado';

/** Estado del enlace según el contrato del revamp (`data-conn`). */
export type ConnSt = 'ok' | 'down' | 'old';

/** Lo que el shell publica para las pieles del revamp (puente de atributos `data-*` en la raíz). */
export interface ShellState {
  st: SessionSt;
  conn: ConnSt;
  layout: 'marcos' | 'zen' | 'original';
  narrow: 'on' | 'off';
  mode: 'ligero' | 'mundo';
  tree: 'on' | 'off';
  side: 'on' | 'off';
  /** Cajón abierto en ventana estrecha; vacío mientras R2 no lo implemente. */
  drawer: '' | 'tree' | 'side';
}

/** Entrada de `deriveShellState`: la sesión visible y las banderas del shell ya resueltas. */
export interface ShellInput {
  session?: {
    status: SessionStatus;
    /** Tipo de la primera interacción pendiente (permiso, plan o pregunta), si la hay. */
    interaction?: InteractionKind;
    /** Entradas de chat cargadas; 0 es una sesión vacía. */
    entries: number;
    end?: EndTone;
  };
  online: boolean;
  /** Servicio conectado pero anterior a las funciones actuales. */
  old: boolean;
  layout: ChatLayout;
  narrow: boolean;
  world: boolean;
  tree: boolean;
  side: boolean;
  drawer?: ShellState['drawer'];
}

/** Banderas del shell que solo conoce el componente raíz (vista actual, modo mundo). */
export interface ShellFlags {
  world: boolean;
  tree: boolean;
  side: boolean;
  drawer?: ShellState['drawer'];
}

const PENDING_ST: Record<InteractionKind, SessionSt> = { permission: 'permiso', plan: 'plan', question: 'pregunta' };

const SHELL_KEYS: readonly (keyof ShellState)[] = ['st', 'conn', 'layout', 'narrow', 'mode', 'tree', 'side', 'drawer'];

/**
 * Estado de la sesión visible para `data-st`. Lo pendiente gana a «trabajando» salvo en sesiones ya terminadas.
 *
 * @param input entrada del shell.
 * @returns uno de los ocho estados del contrato.
 */
function sessionSt(input: ShellInput): SessionSt {
  const s = input.session;
  if (!input.online) return 'desconectado';
  if (!s) return 'vacio';
  if (s.status === 'ended' || s.status === 'interrupted') return s.end === 'fail' ? 'error' : 'terminada';
  if (s.interaction) return PENDING_ST[s.interaction];
  if (s.status === 'busy' || s.status === 'starting') return 'trabajando';
  return s.entries === 0 ? 'vacio' : 'terminada';
}

/**
 * Deriva los atributos de estado del shell para las pieles del revamp.
 *
 * @param input sesión visible y banderas del shell.
 * @returns valores listos para escribir en la raíz.
 */
export function deriveShellState(input: ShellInput): ShellState {
  const conn: ConnSt = !input.online ? 'down' : input.old ? 'old' : 'ok';
  const layout = input.layout === 'framed' ? 'marcos' : input.layout;
  return {
    st: sessionSt(input),
    conn,
    layout,
    narrow: input.narrow ? 'on' : 'off',
    mode: input.world ? 'mundo' : 'ligero',
    tree: input.tree ? 'on' : 'off',
    side: input.side ? 'on' : 'off',
    drawer: input.drawer ?? '',
  };
}

/**
 * Escribe los atributos del shell solo si cambian.
 *
 * @param root elemento raíz.
 * @param state estado a publicar.
 */
export function applyShellState(root: HTMLElement, state: ShellState): void {
  for (const key of SHELL_KEYS) {
    if (root.dataset[key] !== state[key]) root.dataset[key] = state[key];
  }
}

/**
 * Quita los atributos del shell de la raíz.
 *
 * @param root elemento raíz.
 */
export function clearShellState(root: HTMLElement): void {
  for (const key of SHELL_KEYS) delete root.dataset[key];
}

/**
 * Mantiene `data-mood` / `data-subagents` y los atributos del shell (`data-st`, `data-conn`, `data-layout`, `data-narrow`,
 * `data-mode`, `data-tree`, `data-side`, `data-drawer`) de la raíz al ritmo de la sesión activa.
 *
 * @param root elemento raíz donde escribir.
 * @param flags banderas del shell que solo conoce el componente raíz; se evalúa dentro del efecto (reactiva).
 * @returns función que detiene el seguimiento y limpia los atributos.
 */
export function startRootState(root: HTMLElement, flags?: () => ShellFlags): () => void {
  const stop = $effect.root(() => {
    $effect(() => {
      const s = sessions.active;
      const visible = s ? { status: s.status, pending: sessionPending(s.id, s.status), agents: s.active_agents, end: endTone(s.end_reason) } : undefined;
      applyRootState(root, deriveRootState(visible, connection.online));
    });
    $effect(() => {
      const s = sessions.active;
      const f = flags?.() ?? { world: false, tree: settings.treeOpen, side: settings.sideShown };
      applyShellState(root, deriveShellState({
        session: s ? {
          status: s.status,
          interaction: interactions.head(s.id)?.kind,
          entries: chat.slice(s.id).entries.length,
          end: endTone(s.end_reason),
        } : undefined,
        online: connection.online,
        old: connection.legacy || connection.noSessions,
        layout: chatView.layout,
        narrow: settings.narrow,
        ...f,
      }));
    });
  });
  return () => {
    stop();
    clearRootState(root);
    clearShellState(root);
  };
}
