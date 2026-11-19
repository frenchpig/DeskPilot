import { IpcError } from '../lib/ipc/client.ts';
import type { PermissionScope, PermissionsDoc } from '../lib/ipc/types.ts';
import { ruleError, type RuleList } from '../features/settings/permissions.ts';

const scope = (id: string, label: string, path: string, rules: Partial<Record<RuleList, string[]>>, extra: Partial<PermissionScope> = {}): PermissionScope => ({
  id, label, path, exists: true, lists: id === 'cursor' ? ['allow', 'deny'] : ['allow', 'ask', 'deny'], editable: true, revision: 'r1',
  allow: [], ask: [], deny: [], ...rules, ...extra,
});

/**
 * Permisos de la maqueta (`permissions_get` / `permissions_update`) en memoria, con la misma validación,
 * revisión por ámbito y rechazo por revisión obsoleta que el servicio.
 */
export class MockPermissions {
  private scopes: PermissionScope[] = [
    scope('user', 'Claude · usuario', '/home/ana/.claude/settings.json', {
      allow: ['Bash(git status:*)', 'Bash(git diff:*)', 'Read(~/vacio/**)', 'mcp__agent-team__team_list'],
      deny: ['Bash(rm -rf:*)'],
    }, { default_mode: 'auto' }),
    scope('project', 'Claude · proyecto (compartido)', '/w/deskpilot/.claude/settings.json', { allow: ['Bash(cargo test:*)'], ask: ['Bash(git push:*)'] }),
    scope('local', 'Claude · proyecto (local)', '/w/deskpilot/.claude/settings.local.json', {}, { exists: false }),
    scope('cursor', 'Cursor · usuario', '/home/ana/.cursor/cli-config.json', { allow: ['Shell(ls)', 'Read(**)'] }),
  ];

  get(cwd: string | null): PermissionsDoc {
    return { scopes: cwd ? this.scopes : this.scopes.filter((s) => s.id === 'user' || s.id === 'cursor') };
  }

  update(args: Record<string, unknown>): PermissionScope {
    const at = this.scopes.findIndex((s) => s.id === args.scope);
    if (at < 0) throw new IpcError('remote', `ámbito desconocido: ${String(args.scope)}`);
    const current = this.scopes[at];
    const list = args.list as RuleList;
    if (!current.lists.includes(list)) throw new IpcError('remote', `${current.label} no admite la lista ${list}`);
    if (args.revision !== current.revision) throw new IpcError('conflict', 'los permisos cambiaron; recarga antes de guardar');
    const add = typeof args.add === 'string' ? args.add : null;
    const remove = typeof args.remove === 'string' ? args.remove : null;
    const invalid = add === null ? null : ruleError(add);
    if (invalid) throw new IpcError('remote', invalid);
    let rules = current[list];
    if (add !== null && !rules.includes(add)) rules = [...rules, add];
    if (remove !== null) {
      if (!rules.includes(remove)) throw new IpcError('remote', `la regla «${remove}» ya no está en ${list}`);
      rules = rules.filter((r) => r !== remove);
    }
    const next = { ...current, exists: true, revision: `${current.revision}+`, [list]: rules };
    this.scopes = this.scopes.map((s, i) => (i === at ? next : s));
    return next;
  }
}
