import { palette } from './index.ts';

/**
 * Acción provisional para comandos cuya pantalla llega en otra fase: avisa sin interrumpir.
 *
 * @param label nombre del comando.
 * @param phase fase del plan en la que llega.
 * @returns función que muestra el aviso en la barra de estado.
 */
export function soon(label: string, phase: string): () => void {
  return () => palette.say(`${label}: llega con la fase ${phase}.`);
}
