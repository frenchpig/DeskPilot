/**
 * Subagentes de la sesión visible para las pieles. `root-state.svelte.ts` solo publica su número (`data-subagents`);
 * una piel que dibuje a cada uno (p. ej. el paisaje FSN de «unix») necesita además su nombre y su estado, que viven en
 * los paneles de la sesión (`feed`, los mismos datos del bloque Swarm). Este módulo los ofrece sin que la piel conozca
 * los stores: ella solo recibe la lista ya reducida a `SwarmEntry`.
 */
import { untrack } from 'svelte';
import { feed } from '../../features/panels/feed.svelte.ts';
import { agentKey, type SwarmAgent } from '../../features/panels/model.ts';
import { sessions } from '../stores/index.ts';

/** Un subagente de la ronda actual de la sesión visible. */
export interface SwarmEntry {
  /** Identidad estable de la ejecución (no cambia mientras el subagente vive). */
  key: string;
  label: string;
  kind: string;
  /** `null` mientras trabaja; si no, cómo terminó (`completed`, `failed`, `killed`...). */
  done: string | null;
  /** Última herramienta o acción visible («Edit path.rs», «Bash cargo test»…). */
  tool: string;
}

/**
 * Reduce los subagentes de los paneles a lo que necesita una piel.
 *
 * @param agents subagentes de la ronda actual, en orden de aparición.
 * @returns una entrada por subagente, en el mismo orden.
 */
export function entriesOf(agents: readonly SwarmAgent[]): SwarmEntry[] {
  return agents.map((a) => ({
    key: agentKey(a),
    label: a.label,
    kind: a.kind,
    done: a.done,
    tool: a.lastTool || (a.streaming ? 'escribiendo…' : ''),
  }));
}

/**
 * Huella de una lista: igual si y solo si no cambió ningún subagente ni su estado ni su herramienta.
 *
 * @param list entradas a comparar.
 */
export function signatureOfEntries(list: readonly SwarmEntry[]): string {
  return list.map((e) => `${e.key}\u0001${e.label}\u0001${e.kind}\u0001${e.done ?? ''}\u0001${e.tool}`).join('\u0002');
}

/**
 * Avisa de la lista de subagentes de la sesión visible cada vez que cambia (la sesión activa, sus paneles o el estado de
 * algún subagente). Llama a `onChange` una vez al empezar, con la lista actual (vacía si aún no hay paneles).
 *
 * @param onChange recibe la lista nueva; no se llama si no cambió nada.
 * @returns baja: detiene el seguimiento.
 */
export function watchSwarm(onChange: (list: readonly SwarmEntry[]) => void): () => void {
  let last: string | null = null;
  return $effect.root(() => {
    $effect(() => {
      const list = entriesOf(feed.entry(sessions.activeId)?.data.agents ?? []);
      const sig = signatureOfEntries(list);
      if (sig === last) return;
      last = sig;
      untrack(() => onChange(list));
    });
  });
}
