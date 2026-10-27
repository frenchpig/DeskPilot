/** Los tres agentes y las pistas de opciones de lanzamiento (sugerencias, no una lista cerrada: el servicio valida). */
import type { AgentKind } from '../../lib/types.ts';

export interface AgentInfo {
  id: AgentKind;
  name: string;
  initial: string;
  description: string;
}

export const AGENTS: readonly AgentInfo[] = [
  { id: 'claude', name: 'Claude', initial: 'C', description: 'Claude Code: permisos, preguntas, planes y cola de mensajes.' },
  { id: 'codex', name: 'Codex', initial: 'X', description: 'Codex: sandbox, modo de colaboración y razonamiento.' },
  { id: 'cursor', name: 'Cursor', initial: 'U', description: 'Cursor Agent: modos ask, plan y force.' },
];

export interface OptionHints {
  models: string[];
  modes: string[];
  sandbox: string[];
  collaboration: string[];
  effort: string[];
}

export const AGENT_OPTION_HINTS: Record<AgentKind, OptionHints> = {
  claude: { models: ['opus', 'sonnet', 'haiku'], modes: ['default', 'acceptEdits', 'plan', 'auto'], sandbox: [], collaboration: [], effort: [] },
  codex: { models: [], modes: ['on-request', 'untrusted', 'on-failure', 'never'], sandbox: ['read-only', 'workspace-write', 'danger-full-access'], collaboration: ['default', 'plan'], effort: ['low', 'medium', 'high'] },
  cursor: { models: [], modes: ['ask', 'plan', 'force'], sandbox: [], collaboration: [], effort: [] },
};

/**
 * Nombre visible de un agente.
 *
 * @param kind agente.
 */
export function agentLabel(kind: AgentKind): string {
  return AGENTS.find((a) => a.id === kind)?.name ?? kind;
}

/**
 * Interpreta el proveedor de una sesión anterior.
 *
 * @param provider valor crudo (`claude`, `codex`, `cursor` u otro).
 */
export function agentFromProvider(provider: string): AgentKind {
  return provider === 'cursor' ? 'cursor' : provider === 'codex' ? 'codex' : 'claude';
}

/**
 * `true` si el id es uno de los tres backends.
 *
 * @param value identificador desconocido.
 */
export function isAgentKind(value: string): value is AgentKind {
  return value === 'claude' || value === 'codex' || value === 'cursor';
}
