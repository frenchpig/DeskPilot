/**
 * Marca local de «esta sesión terminó un turno y aún no la miraste», al estilo TUI (`Session::attention`).
 * No viaja en el protocolo: se deriva de transiciones de `SessionStatus`.
 */
import { isFailure } from '../features/shell/session-end.ts';
import type { SessionStatus, SessionSummary } from './types.ts';

/** Evento de atención que acaba de ocurrir. */
export type AttentionKind = 'ask' | 'done' | 'fail';

export interface AttentionHit {
  id: string;
  kind: AttentionKind;
}

/** Lo último visto de una sesión: su estado y si ya estaba interrumpida por un fallo real. */
interface Seen {
  status: SessionStatus;
  failed: boolean;
}

/**
 * ¿La sesión está interrumpida por un fallo real (`agent_crash`, `resume_failed`)? Cortarla al cerrar la app o
 * reiniciar el servicio no cuenta, ni tampoco un motivo desconocido.
 */
function failedOf(s: SessionSummary): boolean {
  return s.status === 'interrupted' && isFailure(s.end_reason);
}

function busyOf(status: SessionStatus): boolean {
  return status === 'busy' || status === 'starting';
}

function waitingOf(status: SessionStatus): boolean {
  return status === 'waiting';
}

/**
 * Sigue las transiciones de estado de cada sesión y recuerda cuáles tienen trabajo recién terminado
 * sin haber sido abiertas.
 */
export class UnseenStore {
  ids = $state.raw<ReadonlySet<string>>(new Set());
  private unseen = new Set<string>();
  private seen = new Map<string, Seen>();

  has(id: string): boolean {
    return this.ids.has(id);
  }

  get count(): number {
    return this.ids.size;
  }

  /**
   * Incorpora el listado vigente.
   *
   * @param list sesiones del servicio.
   * @param visibleId sesión a la vista (pestaña activa en el chat); `null` si se mira otra vista.
   * @returns eventos nuevos de este ciclo (pregunta, fin de turno, fallo).
   */
  observe(list: readonly SessionSummary[], visibleId: string | null): AttentionHit[] {
    const hits: AttentionHit[] = [];
    const live = new Set(list.map((s) => s.id));
    let dirty = false;

    for (const s of list) {
      const prev = this.seen.get(s.id);
      const failedNow = failedOf(s);
      this.seen.set(s.id, { status: s.status, failed: failedNow });
      if (prev === undefined) continue;

      const asked = waitingOf(s.status) && !waitingOf(prev.status);
      const calm = s.status === 'interrupted' && !failedNow;
      const finished = !calm && ((busyOf(prev.status) && !busyOf(s.status)) || (s.status === 'ended' && prev.status !== 'ended'));
      const failed = failedNow && !prev.failed;
      const visible = s.id === visibleId;

      if (visible) {
        if (this.unseen.delete(s.id)) dirty = true;
        if (asked) hits.push({ id: s.id, kind: 'ask' });
        else if (failed) hits.push({ id: s.id, kind: 'fail' });
        continue;
      }

      if (finished) {
        this.unseen.add(s.id);
        dirty = true;
      }
      if (asked) hits.push({ id: s.id, kind: 'ask' });
      else if (failed) hits.push({ id: s.id, kind: 'fail' });
      else if (finished) hits.push({ id: s.id, kind: 'done' });
    }

    for (const id of [...this.unseen]) {
      if (!live.has(id)) {
        this.unseen.delete(id);
        dirty = true;
      }
    }
    for (const id of [...this.seen.keys()]) {
      if (!live.has(id)) this.seen.delete(id);
    }
    if (dirty) this.ids = new Set(this.unseen);
    return hits;
  }
}

export const unseen = new UnseenStore();
