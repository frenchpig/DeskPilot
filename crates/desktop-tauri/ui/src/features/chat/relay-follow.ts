/** Aviso con «Deshacer» tras el cambio automático a la sesión nueva de un relevo. */
import type { PaletteStore } from '../../lib/stores/palette.svelte.ts';
import type { SessionsStore } from '../../lib/stores/sessions.svelte.ts';
import { relayedText } from './relay.ts';

/** Piezas que necesita el seguimiento; `restart` despierta (o reanuda) la sesión indicada. */
export interface RelayFollowDeps {
  sessions: SessionsStore;
  palette: PaletteStore;
  restart: (session: string) => Promise<boolean>;
}

/**
 * Deshace el cambio y vuelve a la sesión vieja; la nueva sigue abierta. Solo la despierta si está hibernada: una
 * viva (el cierre se aplazó o está desactivado) no admite recuperarla y basta con abrirla.
 *
 * @param deps stores y acción de despertar.
 * @param from sesión relevada.
 */
async function undoRelay({ sessions, palette, restart }: RelayFollowDeps, from: string): Promise<void> {
  const hibernated = sessions.list.find((s) => s.id === from)?.end_reason === 'hibernated';
  if (!hibernated || (await restart(from))) sessions.open(from);
  else palette.say('No se pudo deshacer el relevo: la sesión anterior no despertó.');
}

/**
 * Empieza a avisar cada vez que un relevo terminado cambia la pestaña de la vieja por la nueva: «Contexto relevado a
 * «…»» con «Deshacer». La vieja no se olvida ni se borra: solo se duerme, así que deshacer es despertarla.
 *
 * @param deps stores y acción de despertar.
 * @returns función que detiene el seguimiento.
 */
export function startRelayFollow(deps: RelayFollowDeps): () => void {
  const { sessions, palette } = deps;
  sessions.onRelayed = (from, to) => {
    const label = sessions.list.find((s) => s.id === to)?.label;
    if (!label) return;
    palette.offer(relayedText(label), { label: 'Deshacer', run: () => void undoRelay(deps, from) });
  };
  return () => {
    sessions.onRelayed = null;
  };
}
