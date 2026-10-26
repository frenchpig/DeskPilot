// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DialogsStore } from './dialogs.svelte.ts';

describe('pila de diálogos', () => {
  it('open empieza un flujo y push/pop vuelven al anterior', () => {
    const d = new DialogsStore();
    expect(d.current).toBeNull();
    d.open('projects');
    d.push('path');
    expect(d.current?.id).toBe('path');
    expect(d.is('path')).toBe(true);
    d.pop();
    expect(d.current?.id).toBe('projects');
    d.pop();
    expect(d.current).toBeNull();
    d.pop();
    expect(d.stack).toEqual([]);
  });

  it('replace sustituye el de arriba y open descarta el flujo anterior', () => {
    const d = new DialogsStore();
    d.open('projects');
    d.push('github');
    d.replace('launcher', { project: { path: '/p', name: 'p' } });
    expect(d.stack.map((s) => s.id)).toEqual(['projects', 'launcher']);
    d.open('rename', { session: 's1' });
    expect(d.stack).toEqual([{ id: 'rename', props: { session: 's1' } }]);
    d.close();
    expect(d.current).toBeNull();
  });

  it('al vaciarse la pila el foco vuelve a quien lo tenía', async () => {
    const button = document.createElement('button');
    const other = document.createElement('button');
    document.body.append(button, other);
    button.focus();
    const d = new DialogsStore();
    d.open('quit');
    other.focus();
    d.push('close');
    d.pop();
    await Promise.resolve();
    expect(document.activeElement).toBe(other);
    d.close();
    await Promise.resolve();
    expect(document.activeElement).toBe(button);
    button.remove();
    other.remove();
  });
});
