import { describe, expect, it } from 'vitest';
import type { Team } from './model.ts';
import { teamProblems } from './team-form.ts';

const member = (label: string, path = '/p', model = 'm') => ({ id: label, label, path, agent: { backend: 'claude', model } });

describe('teamProblems', () => {
  it('un equipo completo no tiene problemas', () => {
    const team: Team = { id: 't', name: 'Pagos', members: [member('api'), member('web', '~/web')] };
    expect(teamProblems(team)).toEqual([]);
  });

  it('nombra cada problema con quien lo tiene', () => {
    const team: Team = { id: 't', name: ' ', members: [member('api', 'relativa', ''), member('API'), member('')] };
    expect(teamProblems(team)).toEqual([
      'Pon un nombre al equipo.',
      'api: usa una ruta absoluta o ~/ para el proyecto.',
      'api: indica el modelo.',
      'API: el nombre está repetido.',
      'El miembro 3 necesita un nombre.',
    ]);
  });

  it('sin miembros pide uno y rechaza proveedores desconocidos', () => {
    expect(teamProblems({ id: 't', name: 'X', members: [] })).toEqual(['Añade al menos un miembro.']);
    const odd: Team = { id: 't', name: 'X', members: [{ ...member('a'), agent: { backend: 'otro', model: 'm' } }] };
    expect(teamProblems(odd)).toEqual(['a: elige claude, codex o cursor.']);
  });
});
