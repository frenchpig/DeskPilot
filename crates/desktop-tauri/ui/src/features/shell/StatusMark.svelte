<script lang="ts">
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { moodLabelOf } from '../../lib/theme/voice.ts';
  import { agentsText } from '../chat/activity.ts';
  import type { MascotState } from './mascot.ts';
  import { markOf, type EndInfo, type Phase } from './session-end.ts';

  /**
   * Estado de una sesión. `compact` (pestañas y árbol) lo reduce a una marca: ocupado se ve como una fila de puntos que
   * se enciende en secuencia y, si hay subagentes, un contador «×N» que hace un pequeño pop al cambiar.
   * Con `mood` (modo no compacto) y una piel que define `voice.moodLabels` para ese ánimo, el texto visible es la etiqueta
   * temática y el estado neutral queda en `sr-only`.
   * `end` trae el motivo del fin y el silencio de la sesión: una sesión cortada al cerrar la app se ve en pausa con su
   * motivo, solo un fallo real usa la marca de error, y una ocupada sin señales dice desde cuándo no responde.
   * `unknown` (enlace caído) se ve atenuado: lo último que se supo ya no está confirmado.
   */
  let { status, compact = false, agents = 0, mood, end }: {
    status: Phase; compact?: boolean; agents?: number; mood?: MascotState; end?: EndInfo;
  } = $props();

  const voice = $derived(activeVoice());
  const view = $derived(markOf(status, end ?? {}));
  const busy = $derived(view.s === 'busy');
  /** Texto de estado con la voz de la piel; la marca de color nunca es la única señal. */
  const text = $derived(
    view.text ??
    (busy ? (agents > 0 ? `${voice.live} · ${agentsText(agents)}` : voice.live)
    : view.s === 'waiting' ? voice.waiting
    : view.s === 'idle' ? voice.idle
    : view.s === 'interrupted' ? 'Interrumpida'
    : view.s === 'ended' ? 'Terminada'
    : 'Iniciando'),
  );
  /** Etiqueta temática del ánimo; vacía sin `mood`, en modo compacto, con texto propio o en pieles sin esa voz. */
  const themed = $derived(mood && !compact && !view.text ? moodLabelOf(voice, mood) : '');
  const hint = $derived(view.title && compact ? `${text}: ${view.title}` : (view.title ?? (compact ? text : undefined)));
</script>

<span class="status" data-role="st" data-s={view.s} data-tone={view.tone ?? undefined} data-compact={compact} title={hint}>
  {#if busy && compact}
    <span class="status__dots" aria-hidden="true"><i></i><i></i><i></i></span>
  {:else}
    <span class="status__mark" aria-hidden="true"></span>
  {/if}
  {#if themed}
    <span class="status__text sr-only">{text}</span>
    <span class="status__text status__mood" aria-hidden="true">{themed}</span>
  {:else}
    <span class="status__text" class:sr-only={compact}>{text}</span>
  {/if}
  {#if busy && compact && agents > 0}
    {#key agents}<span class="status__agents num pop" aria-hidden="true">×{agents}</span>{/key}
  {/if}
</span>
