<script lang="ts">
  import { themeById } from '../../lib/theme/registry.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import Mascot from '../shell/Mascot.svelte';
  import type { MascotPose } from '../shell/mascot.ts';

  interface Props {
    /** El turno sigue abierto. */
    busy: boolean;
    /** Subagentes de la ronda que aún trabajan. */
    working: number;
    pose: MascotPose | null;
  }
  let { busy, working, pose }: Props = $props();

  const voice = $derived(themeById(prefs.skin).voice);
  const label = $derived(working > 0 ? `${working} ${working === 1 ? 'subagente' : 'subagentes'} en swarm` : voice.live);
</script>

<section class="orch" data-busy={busy} aria-label="Orquestador" aria-live="polite">
  <Mascot mood={busy ? 'running' : 'ok'} {pose} size="xs" />
  <span class="orch__who">{voice.assistant}</span>
  {#if busy}<span class="chip" data-tone="accent">{label}</span>{/if}
</section>

<style>
  @layer components {
    .orch { flex: none; display: flex; align-items: center; gap: var(--space-2); margin: 0 var(--space-4) var(--space-2); padding: var(--space-2) var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); }
    .orch[data-busy='true'] { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
    .orch__who { flex: none; font-size: var(--fs-1); font-weight: 600; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
  }
</style>
