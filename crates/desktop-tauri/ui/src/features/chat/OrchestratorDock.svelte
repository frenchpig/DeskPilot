<script lang="ts">
  import Markdown from '../../lib/md/Markdown.svelte';
  import { foldLines } from '../panels/calc.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import Mascot from '../shell/Mascot.svelte';
  import type { MascotPose } from '../shell/mascot.ts';

  interface Props {
    text: string;
    /** El turno sigue abierto. */
    busy: boolean;
    pose: MascotPose | null;
    /** Hay una acción pendiente: el bloque se reduce a una vista previa de una línea para dejar sitio a la tarjeta. */
    compact?: boolean;
  }
  let { text, busy, pose, compact = false }: Props = $props();

  const voice = $derived(activeVoice());
  const preview = $derived(foldLines(text, 4, 72).visible.join('\n'));
  const empty = $derived(text.trim() === '');
  /** Última línea con contenido: la vista previa del modo compacto. */
  const lastLine = $derived(text.split('\n').findLast((l) => l.trim() !== '')?.trim() ?? '');
</script>

<section class="orch" data-busy={busy} data-compact={compact} aria-label="Orquestador">
  <header class="orch__head">
    <Mascot mood={busy ? 'running' : 'ok'} {pose} size="xs" />
    <span class="orch__who">{voice.assistant}</span>
    {#if busy}<span class="chip" data-tone="accent">{voice.live}</span>{/if}
    {#if compact}<span class="orch__line">{empty ? 'Respondiendo…' : lastLine}</span>{/if}
  </header>
  {#if !compact && empty}
    <p class="orch__empty">Respondiendo…</p>
  {:else if !compact}
    <div class="orch__body"><Markdown source={preview} caret={busy && text !== ''} /></div>
  {/if}
</section>

<style>
  @layer components {
    /* Una línea dentro de la bandeja: sin márgenes propios (los pone la bandeja). */
    .orch { flex: 1 1 16rem; min-width: 0; display: flex; align-items: center; gap: var(--space-2); margin: 0; padding: var(--space-1) var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); }
    .orch[data-busy='true'] { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
    .orch__head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 4px; font-size: var(--fs-1); font-weight: 600; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .orch__who { flex: none; }
    .orch__empty { font-size: var(--fs-2); font-style: italic; color: var(--fg-muted); }
    .orch__body { font-size: var(--fs-2); min-width: 0; overflow-wrap: anywhere; max-height: 7.2em; overflow: hidden; }
    .orch[data-compact='true'] .orch__head { flex: 1 1 auto; min-width: 0; margin-bottom: 0; }
    .orch__line { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-2); font-weight: 400; color: var(--fg-muted); text-transform: none; letter-spacing: normal; }
  }
</style>
