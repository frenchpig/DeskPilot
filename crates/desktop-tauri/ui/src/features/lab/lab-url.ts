/**
 * URL del Laboratorio: la pregunta y el enjambre simulados se fijan al arrancar el servidor simulado,
 * así que cambiarlos es recargar con otros parámetros conservando piel, interfaz y vista actuales.
 */

/** Estado que el Laboratorio fija en la URL al recargar. */
export interface LabUrlState {
  skin: string;
  interfaceMode: string;
  layout: string;
  question: boolean;
  swarm: number;
}

/**
 * Construye la cadena de consulta para recargar con el estado del Laboratorio.
 *
 * @param search consulta actual (se conservan los parámetros que el Laboratorio no toca).
 * @param state piel, interfaz, vista, pregunta y tamaño del enjambre.
 * @returns consulta nueva, con `?` inicial.
 */
export function labSearch(search: string, state: LabUrlState): string {
  const p = new URLSearchParams(search);
  p.set('ipc', 'mock');
  p.set('skin', state.skin);
  p.set('interface', state.interfaceMode);
  p.set('layout', state.layout);
  if (state.question) p.set('q', '1');
  else p.delete('q');
  if (state.swarm > 0) p.set('swarm', String(Math.trunc(state.swarm)));
  else p.delete('swarm');
  return `?${p.toString()}`;
}

/**
 * Lee de la URL si hay pregunta y cuántos subagentes simula el servidor.
 *
 * @param search consulta actual.
 * @returns pregunta activa y tamaño del enjambre (0 si falta o no es válido).
 */
export function labScenario(search: string): { question: boolean; swarm: number } {
  const p = new URLSearchParams(search);
  const swarm = Number(p.get('swarm'));
  return { question: p.get('q') === '1', swarm: Number.isInteger(swarm) && swarm > 0 ? swarm : 0 };
}
