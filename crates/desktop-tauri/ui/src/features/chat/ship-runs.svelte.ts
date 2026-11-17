import type { ShipRun } from './ship.ts';

/**
 * Lanzamientos Ship it por sesión: el compositor escribe; el Mundo lee la fase para el cohete 3D.
 */
class ShipRuns {
  bySession = $state<Record<string, ShipRun>>({});

  /** @returns intento de la sesión, o `null`. */
  of(id: string): ShipRun | null {
    return this.bySession[id] ?? null;
  }

  /** Sustituye el intento de una sesión. */
  set(id: string, run: ShipRun): void {
    this.bySession[id] = run;
  }

  /** Olvida el intento de una sesión (el cohete se apaga). */
  clear(id: string): void {
    delete this.bySession[id];
  }
}

export const shipRuns = new ShipRuns();
