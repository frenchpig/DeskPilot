/**
 * Servidor simulado de lo que usa el chat: búsqueda, índice de archivos, adjuntos, cola y los datos de `panels`
 * que el servicio real envía (comandos `/`, modelos, modos de permisos).
 */
import { IpcError } from '../../lib/ipc/client.ts';
import type { ChatEntry } from '../../lib/types.ts';
import type { MockContext, MockHandler } from '../shell/boot.ts';
import { extras, type QueueItem, type SessionExtras } from './extras.svelte.ts';
import { mockToolDetail } from './mock-detail.ts';
import { localSearch } from './search.svelte.ts';
import type { ShipPhase } from './ship.ts';
import { shipRuns } from './ship-runs.svelte.ts';

const FILES = ['README.md', 'Cargo.toml', 'docs/', 'docs/desktop.md', 'docs/mi plan.md', 'src/', 'src/main.rs', 'src/lib.rs', 'src/transport/', 'src/transport/unix.rs'];
const ALLOWED = /\.(png|jpe?g|gif|webp|pdf)$/i;
const MEDIA: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };
/** Catálogo de modelos que anuncia el servicio simulado por agente (`models_list`). */
const CATALOG: Record<string, string[]> = {
  claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5'],
  codex: ['gpt-5', 'gpt-5-codex'],
  cursor: ['auto', 'sonnet-4.5'],
};
const PAGE = 200;
const MAX_PAGES = 60;

const BASE: SessionExtras = {
  queue: { paused: false, items: [] },
  slashCommands: [
    { name: 'compact', description: 'Compacta el contexto' },
    { name: 'commit', description: 'Crea un commit con los cambios' },
    { name: 'review', description: 'Revisa los cambios pendientes' },
    { name: 'clear', description: 'Borra la conversación' },
  ],
  models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5'],
  permissionModes: ['default', 'plan', 'force'],
};

/** Datos de `panels` que añade el simulador a un snapshot, para que viajen como en el servicio real. */
function rawExtras(session: string): Record<string, unknown> {
  const e = extras.of(session);
  return { queue: e.queue, slash_commands: e.slashCommands, available_models: e.models, permission_modes: e.permissionModes };
}

/** Todo el historial de la sesión (por páginas, como lo lee el servicio al buscar). */
async function allEntries(session: string, ctx: MockContext): Promise<ChatEntry[]> {
  const out: ChatEntry[] = [];
  let before: number | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = (await ctx.base.call('sessions_history', { session, before, limit: PAGE })) as { entries: ChatEntry[]; next_before: number | null };
    out.unshift(...result.entries);
    if (result.next_before === null) break;
    before = result.next_before;
  }
  return out;
}

let attachmentCounter = 0;

export function mockHandlers(): Record<string, MockHandler> {
  const sessions = ['s1', 's2', 's3', 's4', 's5', 's6'];
  for (const id of sessions) extras.set(id, { ...BASE, queue: { paused: false, items: [] } });
  let queueCounter = 0;

  // Gancho para las pruebas de Playwright: deja una cola preparada en una sesión.
  (globalThis as unknown as { __chatMock: unknown }).__chatMock = {
    queue(session: string, texts: string[], paused = false, uncertain = false): void {
      const items: QueueItem[] = texts.map((text, i) => ({ id: `q${++queueCounter}`, text, uncertain: uncertain && i === 0, attachments: [] }));
      extras.setQueue(session, { paused, items });
    },
    /** Fuerza la fase Ship it de una sesión (cohete del Mundo) sin pasar por el agente. */
    ship(session: string, phase: ShipPhase): void {
      shipRuns.set(session, { id: `mock-${phase}`, after: 0, phase, detail: '', started: true });
    },
  };

  return {
    sessions_snapshot: async (_args, _ctx, next) => {
      const out = (await next()) as { summary: { id: string }; panels?: Record<string, unknown> };
      if (out.panels) out.panels = { ...out.panels, ...rawExtras(out.summary.id) };
      return out;
    },
    models_list: (a) => {
      const models = CATALOG[String(a.agent)];
      if (!models) throw new IpcError('invalid_request', 'agent debe ser claude, codex o cursor');
      return { agent: a.agent, models, detected: true, default: models[0], current: [models[0]] };
    },
    session_search: async (a, ctx) => {
      const found = localSearch(await allEntries(a.session, ctx), String(a.query));
      return { entries: found, next_before: null };
    },
    session_tool_detail: async (a, ctx) => {
      const found = (await allEntries(String(a.session), ctx)).find((e) => 'Tool' in e.item && e.item.Tool.id === a.tool_id);
      if (!found || !('Tool' in found.item)) throw new IpcError('not_found', 'La herramienta ya no está en el historial.');
      return mockToolDetail(found.item.Tool);
    },
    // Solo el índice de archivos es de esta feature; worktrees y flujos los simula quien los pinta (panels).
    session_panel: (a, _ctx, next) => (a.panel === 'file_index' ? { content: FILES } : next()),
    attachment_add_path: (a) => {
      const path = String(a.path);
      if (!ALLOWED.test(path)) throw new IpcError('invalid_request', `${path}: no es una imagen (PNG, JPEG, GIF, WebP) ni un PDF`);
      attachmentCounter += 1;
      const ext = path.split('.').pop()?.toLowerCase() ?? '';
      return { id: `att-path-${attachmentCounter}`, name: path.split(/[\\/]/).pop(), bytes: 2048, media_type: MEDIA[ext] };
    },
    attachment_remove: () => undefined,
    session_command: async (a, ctx, next) => {
      const c = a.command as { type: string; data: { session: string; entry?: string; mode?: string; text?: string; before?: string | null } };
      if (c.type === 'edit_queued' || c.type === 'move_queued') {
        const queue = extras.of(c.data.session).queue;
        const index = queue.items.findIndex((i) => i.id === c.data.entry);
        if (!queue.paused || index < 0 || queue.items[index].uncertain) throw new IpcError('conflict', 'Pausa y revisa la cola antes de cambiarla.');
        const items = queue.items.map((i) => ({ ...i }));
        if (c.type === 'edit_queued') {
          if (!c.data.text?.trim() && items[index].attachments.length === 0) throw new IpcError('invalid_request', 'El mensaje no puede estar vacío.');
          items[index].text = c.data.text ?? '';
        } else {
          if (items.some((i) => i.uncertain)) throw new IpcError('conflict', 'Revisa la entrega dudosa.');
          const [item] = items.splice(index, 1);
          const target = c.data.before == null ? items.length : items.findIndex((i) => i.id === c.data.before);
          if (target < 0) throw new IpcError('not_found', 'El destino ya no existe.');
          items.splice(target, 0, item);
        }
        extras.setQueue(c.data.session, { ...queue, items });
        return { ok: true };
      }
      if (c.type === 'pause_queue' || c.type === 'resume_queue') {
        const queue = extras.of(c.data.session).queue;
        if (c.type === 'resume_queue' && queue.items.some((i) => i.uncertain)) throw new IpcError('conflict', 'descarta o revisa el mensaje dudoso antes de reanudar');
        extras.setQueue(c.data.session, { ...queue, paused: c.type === 'pause_queue' });
        return { ok: true };
      }
      if (c.type === 'discard_queued') {
        const queue = extras.of(c.data.session).queue;
        extras.setQueue(c.data.session, { ...queue, items: queue.items.filter((i) => i.id !== c.data.entry) });
        return { ok: true };
      }
      if (c.type === 'set_collaboration_mode') {
        const result = await next();
        const snapshot = (await ctx.base.call('sessions_snapshot', { session: c.data.session })) as Record<string, unknown>;
        ctx.emit({ type: 'delta', data: { session: c.data.session, snapshot: { ...snapshot, collaboration_mode: c.data.mode } as never } });
        return result;
      }
      return next();
    },
  };
}
