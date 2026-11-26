import { describe, expect, it } from 'vitest';
import { lineFor, narratorOf, pokeLine, typedCount } from './narrator.ts';
import { VERBS, objectLabel } from './verbs.ts';

/** Elemento mínimo para `objectLabel`: atributos, un hijo opcional con nombre y texto. */
function fakeEl(attrs: Record<string, string>, text = '', child: string | null = null): Element {
  return {
    getAttribute: (name: string) => attrs[name] ?? null,
    querySelector: () => (child === null ? null : { textContent: child }),
    textContent: text,
  } as unknown as Element;
}

describe('narrador', () => {
  it('reconoce el personaje por el tipo de mascota y cae al loro', () => {
    expect(narratorOf('verbos-calavera')).toBe('calavera');
    expect(narratorOf('verbos-cangrejo')).toBe('cangrejo');
    expect(narratorOf('verbos-loro')).toBe('loro');
    expect(narratorOf(null)).toBe('loro');
    expect(narratorOf('otra-cosa')).toBe('loro');
  });

  it('elige la frase por estado y trata lo desconocido como calma', () => {
    expect(lineFor('loro', 'trabajando')).toBe(lineFor('loro', 'trabajando'));
    expect(lineFor('loro', 'permiso')).toBe(lineFor('loro', 'pregunta'));
    expect(lineFor('loro', 'error')).toBe(lineFor('loro', 'desconectado'));
    expect(lineFor('loro', 'nada')).toBe(lineFor('loro', 'vacio'));
    expect(lineFor('loro', null)).toBe(lineFor('loro', 'terminada'));
    expect(lineFor('loro', 'trabajando')).not.toBe(lineFor('loro', 'error'));
  });

  it('rota las reacciones al toque', () => {
    expect(pokeLine('loro', 0)).not.toBe(pokeLine('loro', 1));
    expect(pokeLine('loro', 3)).toBe(pokeLine('loro', 0));
  });

  it('cuenta las letras escritas dentro de los límites', () => {
    expect(typedCount(0, 20, 38)).toBe(0);
    expect(typedCount(-50, 20, 38)).toBe(0);
    expect(typedCount(500, 20, 38)).toBe(19);
    expect(typedCount(5000, 20, 38)).toBe(20);
  });
});

describe('verbos', () => {
  it('son nueve, con ids únicos', () => {
    expect(VERBS).toHaveLength(9);
    expect(new Set(VERBS.map((v) => v.id)).size).toBe(9);
  });

  it('solo Mirar y Tirar carecen de control propio', () => {
    expect(VERBS.filter((v) => v.target === null).map((v) => v.id)).toEqual(['Mirar', 'Tirar']);
  });

  it('cada verbo trae pista, título y frase', () => {
    for (const v of VERBS) {
      expect(v.hint).not.toBe('');
      expect(v.title).not.toBe('');
      expect(v.line).not.toBe('');
    }
  });

  it('la etiqueta del objeto prefiere el nombre accesible y se acota', () => {
    expect(objectLabel(fakeEl({ 'aria-label': 'Abrir la terminal' }))).toBe('Abrir la terminal');
    expect(objectLabel(fakeEl({}, '  Encolar   2 '))).toBe('Encolar');
    expect(objectLabel(fakeEl({}, '', 'Agente'))).toBe('Agente');
    expect(objectLabel(fakeEl({}, 'x'.repeat(80))).length).toBe(34);
    expect(objectLabel(fakeEl({}))).toBe('');
  });
});
