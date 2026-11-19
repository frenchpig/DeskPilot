import { describe, expect, it, vi } from 'vitest';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { PermissionScope } from '../../lib/ipc/types.ts';
import { broadRuleWarning, composeRule, RULE_MAX, ruleError, scopeAgent, scopeLists } from './permissions.ts';
import { PermissionsEditor } from './permissions.svelte.ts';

const scope = (extra: Partial<PermissionScope> = {}): PermissionScope => ({
  id: 'user', label: 'Claude · usuario', path: '/h/.claude/settings.json', exists: true, lists: ['allow', 'ask', 'deny'],
  editable: true, revision: 'r1', allow: [], ask: [], deny: [], ...extra,
});

describe('reglas de permisos', () => {
  it('compone la regla con o sin alcance', () => {
    expect(composeRule(' Write ', ' ~/.claude/revisiones-merge/aprobada ')).toBe('Write(~/.claude/revisiones-merge/aprobada)');
    expect(composeRule('WebSearch', '  ')).toBe('WebSearch');
  });

  it('valida la sintaxis igual que el servicio', () => {
    for (const ok of ['Bash', 'Write(~/.claude/revisiones-merge/aprobada)', 'Bash(git diff:*)', 'mcp__agent-team__team_list', 'Read(./a (b).md)']) {
      expect(ruleError(ok), ok).toBeNull();
    }
    for (const bad of ['', ' Bash', 'Bash(', 'Bash()', 'Bash(x', '1Bash', 'Ba sh', 'Bash)', 'Bash(a\nb)', 'a'.repeat(RULE_MAX + 1)]) {
      expect(ruleError(bad), JSON.stringify(bad)).not.toBeNull();
    }
  });

  it('avisa de las reglas permitidas que no acotan una herramienta sensible', () => {
    expect(broadRuleWarning('Bash(*)', 'allow')).toContain('Bash');
    expect(broadRuleWarning('Write(**)', 'allow')).toContain('Write');
    expect(broadRuleWarning('Shell', 'allow')).toContain('Shell');
    for (const wide of ['Bash(*:*)', 'Read(~/**/*)', 'Edit(./**)', 'Write(//**)']) expect(broadRuleWarning(wide, 'allow'), wide).not.toBeNull();
    expect(broadRuleWarning('Read(~/vacio/**)', 'allow')).toBeNull();
    expect(broadRuleWarning('Bash(git diff:*)', 'allow')).toBeNull();
    expect(broadRuleWarning('Write(~/.claude/revisiones-merge/aprobada)', 'allow')).toBeNull();
    expect(broadRuleWarning('WebSearch', 'allow')).toBeNull();
    expect(broadRuleWarning('Bash(*)', 'deny')).toBeNull();
    expect(broadRuleWarning('Bash', 'ask')).toBeNull();
  });

  it('las listas y herramientas dependen del agente del ámbito', () => {
    expect(scopeLists(scope({ lists: ['deny', 'allow'] }))).toEqual(['allow', 'deny']);
    expect(scopeAgent({ id: 'cursor' })).toBe('cursor');
    expect(scopeAgent({ id: 'local' })).toBe('claude');
  });
});

describe('editor de permisos', () => {
  const ipcWith = (call: ReturnType<typeof vi.fn>) => ({ call }) as unknown as IpcClient;

  it('carga los ámbitos del proyecto y guarda con la revisión leída', async () => {
    const saved = scope({ revision: 'r2', allow: ['Read'] });
    const call = vi.fn().mockResolvedValueOnce({ scopes: [scope()] }).mockResolvedValueOnce(saved);
    const editor = new PermissionsEditor();
    await editor.load(ipcWith(call), '/w/p');
    expect(call).toHaveBeenNthCalledWith(1, 'permissions_get', { cwd: '/w/p' });
    await expect(editor.add(ipcWith(call), editor.scopes[0], 'allow', 'Read')).resolves.toBe(true);
    expect(call).toHaveBeenNthCalledWith(2, 'permissions_update', { cwd: '/w/p', scope: 'user', list: 'allow', revision: 'r1', add: 'Read' });
    expect(editor.scopes[0]).toEqual(saved);
    expect(editor.notice?.tone).toBe('ok');
    expect(editor.busy).toBeNull();
  });

  it('no llama al servicio con una regla inválida', async () => {
    const call = vi.fn();
    const editor = new PermissionsEditor();
    await expect(editor.add(ipcWith(call), scope(), 'allow', 'Bash(')).resolves.toBe(false);
    expect(call).not.toHaveBeenCalled();
    expect(editor.notice?.tone).toBe('danger');
  });

  it('ante un conflicto recarga y avisa sin guardar', async () => {
    const call = vi.fn()
      .mockResolvedValueOnce({ scopes: [scope()] })
      .mockRejectedValueOnce(new IpcError('conflict', 'los permisos cambiaron'))
      .mockResolvedValueOnce({ scopes: [scope({ revision: 'r9', deny: ['Bash'] })] });
    const editor = new PermissionsEditor();
    await editor.load(ipcWith(call), null);
    await expect(editor.remove(ipcWith(call), editor.scopes[0], 'deny', 'Bash')).resolves.toBe(false);
    expect(editor.scopes[0].revision).toBe('r9');
    expect(editor.notice).toMatchObject({ tone: 'warn' });
    expect(editor.notice?.text).toContain('cambió fuera de la app');
  });

  it('una lectura vieja que llega tarde no pisa la nueva ni cambia el proyecto de las ediciones', async () => {
    let slow: (doc: unknown) => void = () => {};
    const call = vi.fn()
      .mockReturnValueOnce(new Promise((resolve) => { slow = resolve; }))
      .mockResolvedValueOnce({ scopes: [scope({ id: 'local', revision: 'nuevo' })] })
      .mockResolvedValueOnce(scope({ id: 'local', revision: 'r2' }));
    const editor = new PermissionsEditor();
    const old = editor.load(ipcWith(call), '/w/viejo');
    await editor.load(ipcWith(call), '/w/nuevo');
    slow({ scopes: [scope({ id: 'local', revision: 'viejo' })], project_error: 'x' });
    await old;
    expect(editor.scopes[0].revision).toBe('nuevo');
    expect(editor.projectError).toBeNull();
    await editor.add(ipcWith(call), editor.scopes[0], 'allow', 'Read');
    expect(call).toHaveBeenLastCalledWith('permissions_update', expect.objectContaining({ cwd: '/w/nuevo', revision: 'nuevo' }));
  });

  it('muestra el error de lectura', async () => {
    const editor = new PermissionsEditor();
    await editor.load(ipcWith(vi.fn().mockRejectedValue(new IpcError('unsupported', 'Este servicio no gestiona los permisos todavía.'))), null);
    expect(editor.phase).toBe('error');
    expect(editor.loadError).toContain('no gestiona');
  });
});
