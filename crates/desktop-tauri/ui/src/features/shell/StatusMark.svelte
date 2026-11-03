<script lang="ts">
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { moodLabelOf } from '../../lib/theme/voice.ts';
  import type { SessionStatus } from '../../lib/types.ts';
  import { agentsText } from '../chat/activity.ts';
  import type { MascotState } from './mascot.ts';

  /**
   * Estado de una sesión. `compact` (pestañas y árbol) lo reduce a una marca: ocupado se ve como una fila de puntos que
   * se enciende en secuencia y, si hay subagentes, un contador «×N» que hace un pequeño pop al cambiar.
   * Con `mood` (modo no compacto) y una piel que define `voice.moodLabels` para ese ánimo, el texto visible es la etiqueta
   * temática y el estado neutral queda en `sr-only`.
   */
  let { status, compact = false, agents = 0, mood }: { status: SessionStatus; compact?: boolean; agents?: number; mood?: MascotState } = $props();

  const voice = $derived(activeVoice());
  const busy = $derived(status === 'busy');
  /** Texto de estado con la voz de la piel; la marca de color nunca es la única señal. */
  const text = $derived(
    busy ? (agents > 0 ? `${voice.live} · ${agentsText(agents)}` : voice.live)
    : status === 'waiting' ? voice.waiting
    : status === 'idle' ? voice.idle
    : status === 'interrupted' ? 'Interrumpida'
    : status === 'ended' ? 'Terminada'
    : 'Iniciando',
  );
  /** Etiqueta temática del ánimo; vacía sin `mood`, en modo compacto o en pieles sin esa voz. */
  const themed = $derived(mood && !compact ? moodLabelOf(voice, mood) : '');
</script>

<span class="status" data-s={status} data-compact={compact} title={compact ? text : undefined}>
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
