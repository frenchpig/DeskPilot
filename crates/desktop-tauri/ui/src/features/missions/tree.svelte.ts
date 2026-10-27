/**
 * Datos para que el shell muestre las misiones bajo cada proyecto del árbol. Una misión pertenece a un
 * proyecto si el equipo con el que se inició tiene un miembro en su carpeta. El resumen del tablero solo
 * trae el nombre del equipo, así que se cruza con `team_list` (se carga una vez y al cambiar el tablero).
 */
import { missions, rt } from '../../lib/stores/index.ts';
import { attentionMark, summaryOrder, urgent, type Tone } from './derive.ts';
import { parseRows, parseTeams, type Row, type Team } from './model.ts';

/** Misión mostrada bajo un proyecto. */
export interface TreeMission {
  id: string;
  title: string;
  /** Símbolo de estado (ver `StateIcon`) y su tono. */
  glyph: string;
  tone: Tone;
  label: string;
  /** Necesita que la persona haga algo. */
  urgent: boolean;
}

/** Quita barras finales para comparar rutas. */
const normalize = (path: string): string => path.replace(/\/+$/, '');

/**
 * Misiones de un proyecto a partir del resumen y los equipos.
 *
 * @param rows filas del resumen del tablero.
 * @param teams equipos conocidos.
 * @param path carpeta del proyecto.
 * @returns las misiones cuyo equipo tiene un miembro en esa carpeta, lo urgente primero.
 */
export function missionsOfProject(rows: readonly Row[], teams: readonly Team[], path: string): TreeMission[] {
  const target = normalize(path);
  const names = new Set(teams.filter((t) => t.members.some((m) => normalize(m.path) === target)).map((t) => t.name));
  return summaryOrder(rows.filter((r) => names.has(r.team))).map((r) => {
    const mark = attentionMark(r.attention);
    return { id: r.id, title: r.objective, glyph: mark.glyph, tone: mark.tone, label: mark.label, urgent: urgent(r.attention) };
  });
}

class ProjectMissions {
  teams = $state.raw<Team[]>([]);
  private loaded = false;

  /** Carga los equipos una vez; llamar de nuevo con `force` tras guardar uno. */
  async load(force = false): Promise<void> {
    if (this.loaded && !force) return;
    this.loaded = true;
    try {
      this.teams = parseTeams(await rt().ipc.call('team_list'));
    } catch {
      this.loaded = false;
    }
  }

  /**
   * Misiones de un proyecto (reactivo: se recalcula con el tablero y los equipos).
   *
   * @param path carpeta del proyecto.
   */
  forProject(path: string): TreeMission[] {
    return missionsOfProject(parseRows(missions.board?.overview), this.teams, path);
  }
}

export const projectMissions = new ProjectMissions();
