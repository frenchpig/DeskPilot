<script lang="ts">
  import Markdown from '../../lib/md/Markdown.svelte';
  import { themeById } from '../../lib/theme/registry.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { foldLines } from '../panels/calc.ts';
  import Mascot from '../shell/Mascot.svelte';
  import type { MascotPose } from '../shell/mascot.ts';

  interface Props {
    /** Texto del turno (stream o último Assistant). */
    text: string;
    /** El turno sigue abierto. */
    busy: boolean;
    /** Subagentes de la ronda que aún trabajan. */
    working: number;
    pose: MascotPose | null;
  }
  let { text, busy, working, pose }: Props = $props();

  const voice = $derived(themeById(prefs.skin).voice);
  const preview = $derived(foldLines(text, 4, 72).visible.join('\n'));
  const empty = $derived(text.trim() === '');
  const label = $derived(empty ? (working > 0 ? `Delegando a ${working} ${working === 1 ? 'subagente' : 'subagentes'}` : 'Respondiendo…') : '');
</script>

<section class="orch" data-busy={busy} aria-label="Orquestador">
  <header class="orch__head">
    <Mascot mood={busy ? 'running' : 'ok'} {pose} size="xs" />
    <span class="orch__who">{voice.assistant}</span>
    {#if busy}<span class="chip" data-tone="accent">{working > 0 ? `${working} en swarm` : voice.live}</span>{/if}
  </header>
  {#if empty}
    <p class="orch__empty">{label}</p>
  {:else}
    <div class="orch__body"><Markdown source={preview} caret={busy && text !== ''} /></div>
  {/if}
</section>

<style>
  @layer components {
    .orch { flex: none; margin: 0 var(--space-4) var(--space-2); padding: var(--space-2) var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); }
    .orch[data-busy='true'] { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
    .orch__head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 4px; font-size: var(--fs-1); font-weight: 600; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .orch__who { flex: none; }
    .orch__empty { font-size: var(--fs-2); font-style: italic; color: var(--fg-muted); }
    .orch__body { font-size: var(--fs-2); min-width: 0; overflow-wrap: anywhere; max-height: 7.2em; overflow: hidden; }
  }
</style>
