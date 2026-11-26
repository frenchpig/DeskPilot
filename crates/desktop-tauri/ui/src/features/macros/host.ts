/**
 * `MacroHost` real: conecta el ejecutor de macros con los stores y las acciones que la app ya usa (crear sesión,
 * enviar mensajes, `/comandos` locales, terminal de la persona y misiones). No duplica nada: cada método delega.
 */
import type { AgentKind } from '../../lib/ipc/gen/AgentKind.ts';
import { rt, sessions } from '../../lib/stores/index.ts';
import { sendMessage } from '../chat/actions.ts';
import { selectedText } from '../chat/commands.ts';
import { localCommand } from '../chat/completion.ts';
import { composerFill } from '../chat/composer-fill.svelte.ts';
import { drafts } from '../chat/history.ts';
import { runLocalCommand } from '../chat/local-commands.ts';
import { terminal } from '../chat/terminal.svelte.ts';
import { disk } from '../panels/feed.svelte.ts';
import { worktreesOf } from '../panels/disk.ts';
import { createSession } from '../shell/session-actions.ts';
import type { ConfirmRequest, MacroHost, RunContext } from './runner.ts';
import { mentionsIn } from './vars.ts';

/** Agente cuyo lanzador ofrece esfuerzo de razonamiento (`SessionLauncher.picked`); en los demás se omite. */
const EFFORT_AGENTS: readonly AgentKind[] = ['codex'];

/** Rama de la carpeta de la sesión según el panel de worktrees, o `''` si no se pudo leer. */
async function branchOf(session: string, cwd: string): Promise<string> {
  await disk.load(rt().ipc, session, 'worktrees');
  const entry = disk.entry(session, 'worktrees');
  const same = (a: string, b: string): boolean => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
  return worktreesOf(entry).items.find((w) => same(w.path, cwd))?.branch ?? '';
}

/**
 * Efectos reales de las macros.
 *
 * @param confirm pide confirmación a la persona (el diálogo lo aporta la interfaz de macros).
 * @returns el host.
 */
export function createMacroHost(confirm: (request: ConfirmRequest) => Promise<boolean>): MacroHost {
  return {
    async context(): Promise<RunContext> {
      const active = sessions.active;
      const session = active?.id ?? null;
      return {
        session,
        agent: active?.agent ?? null,
        proyecto: active?.project ?? '',
        rama: active ? await branchOf(active.id, active.cwd) : '',
        seleccion: selectedText(),
        archivos: session ? mentionsIn(drafts.get(session)) : [],
      };
    },
    confirm,
    async openSession({ agent, effort, planPrompt }) {
      const active = sessions.active;
      const kind = agent ?? active?.agent;
      if (!active || !kind) return null;
      const options = { plan_prompt: planPrompt, ...(effort && EFFORT_AGENTS.includes(kind) ? { reasoning_effort: effort } : {}) };
      return createSession(kind, active.cwd, { options, open: false });
    },
    async slash(session, command, arg) {
      const text = arg ? `/${command} ${arg}` : `/${command}`;
      const local = localCommand(text);
      if (local) {
        runLocalCommand(local.name, local.arg);
        return true;
      }
      return this.send(session, text);
    },
    async shell(session, command) {
      const cwd = sessions.list.find((s) => s.id === session)?.cwd ?? '';
      terminal.prepare(session, cwd, command, false);
      if (!(await terminal.run(session, cwd))) return false;
      const last = terminal.runs(session).at(-1);
      return last?.exitCode === 0 && !last.error;
    },
    async mission(team, objective) {
      const { missionsUi } = await import('../missions/controller.svelte.ts');
      const active = sessions.active;
      const coordinator = { backend: active?.agent ?? 'claude', model: active ? (sessions.meta[active.id]?.model ?? '') : '' };
      return missionsUi.start(team, coordinator, objective);
    },
    fill(session, text) {
      drafts.set(session, text);
      composerFill.request(session);
    },
    async send(session, text) {
      if (session === sessions.activeId) return sendMessage(text);
      return rt().actions.run({ type: 'send', data: { session, text: text.trim(), attachments: [] } });
    },
    reveal(session) {
      sessions.open(session);
    },
  };
}
