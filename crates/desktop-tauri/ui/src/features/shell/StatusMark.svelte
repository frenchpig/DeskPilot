<script lang="ts">
  import { themeById } from '../../lib/theme/registry.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import type { SessionStatus } from '../../lib/types.ts';

  let { status, compact = false }: { status: SessionStatus; compact?: boolean } = $props();

  const voice = $derived(themeById(prefs.skin).voice);
  /** Texto de estado con la voz de la piel; la marca de color nunca es la única señal. */
  const text = $derived(
    status === 'busy' ? voice.live
    : status === 'waiting' ? voice.waiting
    : status === 'idle' ? voice.idle
    : status === 'interrupted' ? 'Interrumpida'
    : status === 'ended' ? 'Terminada'
    : 'Iniciando',
  );
</script>

<span class="status" data-s={status} data-compact={compact} title={compact ? text : undefined}>
  <span class="status__mark" aria-hidden="true"></span>
  <span class="status__text" class:sr-only={compact}>{text}</span>
</span>
