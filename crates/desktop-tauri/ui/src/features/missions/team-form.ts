import { BACKENDS, type Team } from './model.ts';

/** Ruta absoluta de Linux (`/x`), con `~/`, de unidad de Windows (`C:\x`, `C:/x`) o UNC (`\\servidor\x`). */
const ABSOLUTE_PATH = /^(\/|~\/|[a-zA-Z]:[\\/]|\\\\)/;

/**
 * Qué falta o está mal en un equipo antes de enviarlo (el servicio valida igualmente: carpeta existente,
 * modelo disponible). Sirve para explicar el problema junto al formulario en vez de esperar al error.
 *
 * @param team equipo en edición.
 * @returns una frase por problema; vacío si se puede enviar.
 */
export function teamProblems(team: Team): string[] {
  const problems: string[] = [];
  if (team.name.trim() === '') problems.push('Pon un nombre al equipo.');
  if (team.members.length === 0) problems.push('Añade al menos un miembro.');
  const labels = new Set<string>();
  team.members.forEach((m, i) => {
    const who = m.label.trim() || `El miembro ${i + 1}`;
    if (m.label.trim() === '') problems.push(`El miembro ${i + 1} necesita un nombre.`);
    else if (labels.has(m.label.trim().toLowerCase())) problems.push(`${who}: el nombre está repetido.`);
    labels.add(m.label.trim().toLowerCase());
    if (!ABSOLUTE_PATH.test(m.path)) problems.push(`${who}: usa una ruta absoluta o ~/ para el proyecto.`);
    if (!(BACKENDS as readonly string[]).includes(m.agent.backend)) problems.push(`${who}: elige claude, codex o cursor.`);
    if (m.agent.model.trim() === '') problems.push(`${who}: indica el modelo.`);
  });
  return problems;
}
