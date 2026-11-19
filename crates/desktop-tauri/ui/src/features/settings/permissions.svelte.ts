import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { PermissionScope } from '../../lib/ipc/types.ts';
import { ruleError, type RuleList } from './permissions.ts';

export type PermissionsPhase = 'idle' | 'loading' | 'ready' | 'error';

/** Resultado de una edición, con el texto que se muestra a la persona. */
export interface EditNotice {
  tone: 'ok' | 'warn' | 'danger';
  text: string;
}

/**
 * Estado de la sección «Permisos»: ámbitos leídos del servicio (`permissions_get`) y edición de una regla
 * cada vez (`permissions_update`) con la revisión del archivo. Si el archivo cambió fuera de la app, recarga
 * y avisa sin guardar.
 */
export class PermissionsEditor {
  phase = $state<PermissionsPhase>('idle');
  scopes = $state.raw<PermissionScope[]>([]);
  loadError = $state('');
  notice = $state.raw<EditNotice | null>(null);
  /** Edición en curso (ámbito y lista), para desactivar sus controles. */
  busy = $state<string | null>(null);
  /** Por qué no se listan los ámbitos del proyecto, si su carpeta no es válida. */
  projectError = $state<string | null>(null);
  /** Proyecto al que pertenecen los ámbitos mostrados: las ediciones van siempre a ese. */
  private cwd: string | null = null;
  /** Última lectura pedida; una respuesta anterior que llegue tarde se descarta. */
  private request = 0;

  /**
   * Lee los ámbitos del usuario y, con `cwd`, los del proyecto.
   *
   * @param ipc cliente del núcleo.
   * @param cwd carpeta del proyecto de la sesión activa, o `null`.
   */
  async load(ipc: IpcClient, cwd: string | null): Promise<void> {
    const request = ++this.request;
    this.phase = 'loading';
    try {
      const doc = await ipc.call('permissions_get', { cwd });
      if (request !== this.request) return;
      this.cwd = cwd;
      this.scopes = doc.scopes;
      this.projectError = doc.project_error ?? null;
      this.phase = 'ready';
    } catch (e) {
      if (request !== this.request) return;
      this.loadError = toIpcError(e).message;
      this.phase = 'error';
    }
  }

  /**
   * Añade una regla a una lista.
   *
   * @returns `true` si se guardó (o ya estaba).
   */
  add(ipc: IpcClient, scope: PermissionScope, list: RuleList, rule: string): Promise<boolean> {
    const invalid = ruleError(rule);
    if (invalid) {
      this.notice = { tone: 'danger', text: invalid };
      return Promise.resolve(false);
    }
    return this.update(ipc, scope, list, { add: rule }, `Añadida «${rule}» a ${scope.label}.`);
  }

  /** Quita una regla de una lista. */
  remove(ipc: IpcClient, scope: PermissionScope, list: RuleList, rule: string): Promise<boolean> {
    return this.update(ipc, scope, list, { remove: rule }, `Quitada «${rule}» de ${scope.label}.`);
  }

  private async update(ipc: IpcClient, scope: PermissionScope, list: RuleList, change: { add?: string; remove?: string }, done: string): Promise<boolean> {
    if (!scope.revision) return false;
    this.busy = `${scope.id}:${list}`;
    try {
      const next = await ipc.call('permissions_update', { cwd: this.cwd, scope: scope.id, list, revision: scope.revision, ...change });
      this.scopes = this.scopes.map((s) => (s.id === next.id ? next : s));
      this.notice = { tone: 'ok', text: `${done} Se aplica a las sesiones nuevas o reanudadas.` };
      return true;
    } catch (e) {
      const error = toIpcError(e);
      if (error.code === 'conflict') {
        await this.load(ipc, this.cwd);
        this.notice = { tone: 'warn', text: `${scope.label} cambió fuera de la app; se recargó sin guardar. Revisa y vuelve a intentarlo.` };
      } else {
        this.notice = { tone: 'danger', text: error.message };
      }
      return false;
    } finally {
      this.busy = null;
    }
  }
}
