import { describe, expect, it } from 'vitest';
import { buildCommand, defaultForm, DEFAULT_LENSES, FRONTS, LENSES, MAX_GOAL_CHARS, type AnalysisForm } from './prompt.ts';

const PROJECT = '/home/wiwo/vacio/portal-wiwo';

function form(patch: Partial<AnalysisForm> = {}): AnalysisForm {
  return { ...defaultForm(), ...patch };
}

describe('catálogo', () => {
  it('todas las lentes y frentes tienen id único y explicación', () => {
    for (const list of [LENSES, FRONTS]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      for (const x of list) expect(x.description.length).toBeGreaterThan(10);
    }
  });

  it('el formulario por defecto marca las 5 lentes por defecto y todos los frentes', () => {
    const f = defaultForm();
    expect(f.lenses).toEqual(DEFAULT_LENSES);
    expect(f.fronts).toEqual(FRONTS.map((x) => x.id));
  });
});

describe('mejoras, modo general', () => {
  it('sin alcance ni cambios analiza el proyecto y deja que la skill elija las lentes', () => {
    expect(buildCommand(form(), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras .' });
  });

  it('lentes distintas de las por defecto, exhaustivo y objetivo viajan como argumentos', () => {
    const r = buildCommand(form({ scope: 'src/missions', lenses: ['funcional', 'dx'], exhaustive: true, goal: 'que crear misiones sea más rápido' }), PROJECT);
    expect(r).toEqual({ ok: true, command: '/equipo-mejoras src/missions lentes=funcional,dx exhaustivo=sí objetivo="que crear misiones sea más rápido"' });
  });

  it('sin lentes marcadas es un error', () => {
    expect(buildCommand(form({ lenses: [] }), PROJECT)).toEqual({ ok: false, error: 'Marca al menos un enfoque.' });
  });

  it('más de 5 lentes es un error', () => {
    const r = buildCommand(form({ lenses: LENSES.slice(0, 6).map((l) => l.id) }), PROJECT);
    expect(r.ok).toBe(false);
  });

  it('las lentes se envían en el orden del catálogo, sin duplicados ni desconocidas', () => {
    const r = buildCommand(form({ lenses: ['dx', 'funcional', 'dx', 'inventada'] }), PROJECT);
    expect(r).toEqual({ ok: true, command: '/equipo-mejoras . lentes=funcional,dx' });
  });
});

describe('mejoras, modo funcional', () => {
  it('exige alcance', () => {
    expect(buildCommand(form({ mode: 'funcional' }), PROJECT)).toEqual({ ok: false, error: 'El modo funcional necesita un módulo o carpeta.' });
  });

  it('ignora las lentes y entrecomilla módulos con espacios', () => {
    const r = buildCommand(form({ mode: 'funcional', scope: '  cola de mensajes ', lenses: ['dx'] }), PROJECT);
    expect(r).toEqual({ ok: true, command: '/equipo-mejoras "cola de mensajes" modo=funcional' });
  });
});

describe('auditoría', () => {
  it('proyecto completo con todos los frentes', () => {
    expect(buildCommand(form({ kind: 'auditoria' }), PROJECT)).toEqual({ ok: true, command: '/auditoria-suite proyecto' });
  });

  it('sistema rápida ignora los frentes y el alcance', () => {
    const r = buildCommand(form({ kind: 'auditoria', target: 'sistema', quick: true, fronts: ['produccion'], scope: 'src' }), PROJECT);
    expect(r).toEqual({ ok: true, command: '/auditoria-suite sistema rápida' });
  });

  it('subconjunto de frentes, alcance y objetivo', () => {
    const r = buildCommand(form({ kind: 'auditoria', fronts: ['codigo-seguridad', 'produccion'], scope: 'crates/core', goal: 'antes de publicar' }), PROJECT);
    expect(r).toEqual({ ok: true, command: '/auditoria-suite proyecto crates/core frentes=codigo-seguridad,produccion foco="antes de publicar"' });
  });

  it('sin frentes en modo completo es un error', () => {
    expect(buildCommand(form({ kind: 'auditoria', fronts: [] }), PROJECT).ok).toBe(false);
  });
});

describe('validación de alcance y objetivo', () => {
  it('rechaza subir de carpeta y comillas', () => {
    expect(buildCommand(form({ scope: '../otro' }), PROJECT).ok).toBe(false);
    expect(buildCommand(form({ scope: 'src/../../x' }), PROJECT).ok).toBe(false);
    expect(buildCommand(form({ scope: 'src"x' }), PROJECT).ok).toBe(false);
  });

  it('una ruta absoluta dentro del proyecto pasa a relativa; fuera es un error', () => {
    expect(buildCommand(form({ scope: `${PROJECT}/src/` }), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras src' });
    expect(buildCommand(form({ scope: PROJECT }), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras .' });
    expect(buildCommand(form({ scope: '/etc' }), PROJECT).ok).toBe(false);
    expect(buildCommand(form({ scope: `${PROJECT}-otro/src` }), PROJECT).ok).toBe(false);
  });

  it('el objetivo se aplana a una línea y cambia comillas dobles por simples', () => {
    const r = buildCommand(form({ goal: 'mejorar\n  el "chat"\t ya ' }), PROJECT);
    expect(r).toEqual({ ok: true, command: '/equipo-mejoras . objetivo="mejorar el \'chat\' ya"' });
  });

  it('el alcance no puede llevar = ni ser una palabra reservada de la auditoría', () => {
    expect(buildCommand(form({ scope: 'lentes=dx' }), PROJECT).ok).toBe(false);
    expect(buildCommand(form({ kind: 'auditoria', scope: 'rápida' }), PROJECT).ok).toBe(false);
    expect(buildCommand(form({ kind: 'auditoria', scope: 'sistema' }), PROJECT).ok).toBe(false);
  });

  it('entrecomilla el alcance si no es una ruta simple', () => {
    expect(buildCommand(form({ scope: 'módulo-misiones' }), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras módulo-misiones' });
    expect(buildCommand(form({ scope: 'a+b' }), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras "a+b"' });
  });

  it('un alcance oculto (auditoría del sistema) no se valida ni se envía', () => {
    expect(buildCommand(form({ kind: 'auditoria', target: 'sistema', scope: '../x' }), PROJECT)).toEqual({ ok: true, command: '/auditoria-suite sistema' });
  });

  it('las barras invertidas del objetivo no escapan la comilla de cierre', () => {
    expect(buildCommand(form({ goal: 'ruta C:\\x\\' }), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras . objetivo="ruta C:/x/"' });
  });

  it('un objetivo demasiado largo es un error', () => {
    expect(buildCommand(form({ goal: 'x'.repeat(MAX_GOAL_CHARS + 1) }), PROJECT).ok).toBe(false);
  });

  it('un objetivo solo con espacios no se envía', () => {
    expect(buildCommand(form({ goal: '   \n ' }), PROJECT)).toEqual({ ok: true, command: '/equipo-mejoras .' });
  });
});
