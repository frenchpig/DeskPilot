import { IpcError } from '../lib/ipc/client.ts';
import type { CleanupItem, CleanupResult, WorktreesCleanup } from '../lib/ipc/gen/index.ts';

const REPO = '/w/deskpilot';
const REASON_DIRTY = 'tiene 1 archivos con cambios o sin seguimiento (?1)';
const REASON_IGNORED = 'tiene 2 archivos ignorados que se perderían (.env, node_modules)';
const REASON_NO_COMMITS = 'sin commits propios: la rama no tiene trabajo integrado que respalde retirarla';

const item = (label: string, extra: Partial<CleanupItem>): CleanupItem => ({
  path: `${REPO}-wt-${label}`, label, branch: label, main: false, locked: false, dirty: 0, merged: true, removable: true, reason: '',
  subject: `trabajo de ${label}`, commit_ts: 1_780_000_000, ...extra,
});

/**
 * Los worktrees de la maqueta: el principal, uno fusionado y limpio, uno con un archivo sin seguimiento, uno con
 * archivos ignorados y uno cuya rama no tiene commits propios.
 */
const initial = (): CleanupItem[] => [
  item('master', { path: REPO, main: true, reason: 'es el worktree principal', removable: false, subject: 'inicio' }),
  item('feat/hecha', { path: `${REPO}-wt-hecha` }),
  item('feat/pendiente', { path: `${REPO}-wt-pendiente`, dirty: 1, removable: false, reason: REASON_DIRTY }),
  item('feat/ignorados', { path: `${REPO}-wt-ignorados`, removable: false, reason: REASON_IGNORED }),
  item('feat/vacia', { path: `${REPO}-wt-vacia`, removable: false, reason: REASON_NO_COMMITS }),
];

/**
 * `worktrees_cleanup` de la maqueta: `dry_run` clasifica y entrega un token; `apply` exige ese token, retira
 * solo lo removible y rechaza el resto con su motivo, como el servicio (que nunca fuerza).
 */
export class MockWorktrees {
  private items = initial();
  private token = '';
  private issued = 0;

  /**
   * Atiende una llamada de limpieza.
   *
   * @param args `mode`, y para `apply` también `paths` y `token`.
   * @throws `IpcError` `invalid_request` por parámetros inválidos y `conflict` si el token no vale.
   */
  cleanup(args: Record<string, unknown>): WorktreesCleanup {
    if (args.mode === 'dry_run') return this.plan();
    if (args.mode === 'apply') return this.apply(args.paths, args.token);
    throw new IpcError('invalid_request', 'mode debe ser dry_run o apply');
  }

  private plan(): WorktreesCleanup {
    this.token = `mock-token-${++this.issued}`;
    return { mode: 'dry_run', repo: REPO, base: 'master', token: this.token, items: this.items.map((i) => ({ ...i })), results: [] };
  }

  private apply(paths: unknown, token: unknown): WorktreesCleanup {
    if (typeof token !== 'string' || !token) throw new IpcError('invalid_request', 'apply exige el token de dry_run');
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > 64) throw new IpcError('invalid_request', 'paths debe tener entre 1 y 64 rutas');
    if (token !== this.token) throw new IpcError('conflict', 'el estado de los worktrees cambió desde la simulación: repítela');
    const results = [...new Set(paths as string[])].map((path): CleanupResult => {
      const found = this.items.find((i) => i.path === path);
      if (!found) return { path, ok: false, error: 'la ruta no es un worktree de este repositorio', branch_deleted: false };
      if (!found.removable) return { path, ok: false, error: found.reason, branch_deleted: false };
      this.items = this.items.filter((i) => i !== found);
      return { path, ok: true, error: null, branch_deleted: true };
    });
    this.token = '';
    return { mode: 'apply', repo: '', base: null, token: null, items: [], results };
  }
}
