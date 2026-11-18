import { describe, expect, it } from 'vitest';
import { asciiFrames, asciiMini, POSE_ORDER, SCREENS, type AsciiKind } from './mascot-ascii.ts';
import { mascotState, POSE_OF_TOOL, type MascotState } from './mascot.ts';

const KINDS: AsciiKind[] = ['terminal', 'robot', 'owl', 'cassette'];
const STATES = Object.keys(SCREENS) as MascotState[];
const MAX_COLS = 10;

describe('mascotas ASCII (mascot.rs)', () => {
  it('todos los fotogramas son de tres líneas y caben en el ancho del dibujo', () => {
    for (const kind of KINDS) {
      for (const state of STATES) {
        for (const pose of [null, ...POSE_ORDER]) {
          for (const f of asciiFrames(kind, state, pose)) {
            const lines = f.split('\n');
            expect(lines, `${kind}/${state}/${pose}`).toHaveLength(3);
            for (const l of lines) expect(l.length).toBeLessThanOrEqual(MAX_COLS);
          }
        }
      }
    }
  });

  it('el robot sigue ROBOT.status: terminada = Completed, interrumpida = Killed, error = Failed', () => {
    expect(asciiFrames('robot', mascotState('ended', true), null).every((f) => f.includes('[^_^]') && f.includes('✓'))).toBe(true);
    expect(asciiFrames('robot', mascotState('interrupted', true, 'fail'), null)).toEqual([' [;_;] \n /|▓|\\ \n_■_____']);
    expect(asciiFrames('robot', mascotState('busy', false), null)).toEqual([' [x_x] \n /|▓|\\ \n_✗_____']);
    expect(asciiFrames('robot', 'waiting', null)).toEqual([' [o_o]?\n /|▓|\\ \n_⏳_____']);
  });

  it('en marcha el robot alterna dos fotogramas y descansa con un parpadeo', () => {
    expect(asciiFrames('robot', 'running', null)).toHaveLength(2);
    const idle = asciiFrames('robot', 'idle', null);
    expect(idle.filter((f) => f.includes('[-_-]'))).toHaveLength(1);
    expect(idle.filter((f) => f.includes('[^_^]')).length).toBeGreaterThan(1);
  });

  it('la pose solo cambia el dibujo mientras trabaja', () => {
    for (const kind of KINDS) {
      expect(asciiFrames(kind, 'running', 'shell')).not.toEqual(asciiFrames(kind, 'running', null));
      expect(asciiFrames(kind, 'waiting', 'shell')).toEqual(asciiFrames(kind, 'waiting', null));
    }
  });

  it('cada familia de herramienta tiene pose y «otra» se dibuja como editar', () => {
    expect(Object.keys(POSE_OF_TOOL).sort()).toEqual(['Edit', 'Other', 'Search', 'Shell', 'Spawn', 'Web']);
    expect(POSE_OF_TOOL.Other).toBe(POSE_OF_TOOL.Edit);
  });

  it('un estado sin nada que alternar queda en un solo fotograma', () => {
    expect(asciiFrames('terminal', 'killed', null)).toHaveLength(1);
    expect(asciiFrames('terminal', 'waiting', null)).toHaveLength(1);
  });

  it('el icono de la herramienta se añade solo al mini en marcha', () => {
    expect(asciiMini('robot', 'running', true).every((f) => f.endsWith('⌨'))).toBe(true);
    expect(asciiMini('robot', 'running', false).some((f) => f.endsWith('⌨'))).toBe(false);
    expect(asciiMini('terminal', 'waiting', true)).toEqual(['[?_]']);
  });
});
