<script lang="ts">
  import StatusMark from '../shell/StatusMark.svelte';
  import type { SessionSummary } from '../../lib/types.ts';

  interface Props { summary: SessionSummary; model: string; mode: string; busy: boolean }
  let { summary, model, mode, busy }: Props = $props();

  const MODE_LABEL: Record<string, string> = { plan: 'Plan', force: 'Automático', default: 'Preguntar' };
</script>

<header class="abar">
  <div class="abar__id">
    <h2 class="abar__title">{summary.label}</h2>
    <span class="abar__cwd" title={summary.cwd}>{summary.cwd}</span>
  </div>
  <div class="abar__chips">
    <StatusMark status={busy ? 'busy' : summary.status} />
    <span class="chip">{model}</span>
    <span class="chip" data-tone="accent">{MODE_LABEL[mode] ?? mode}</span>
  </div>
</header>

<style>
  @layer components {
    .abar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); min-height: 48px; }
    .abar__id { min-width: 0; display: grid; }
    .abar__title { font-size: var(--fs-4); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .abar__cwd { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .abar__chips { display: flex; align-items: center; gap: var(--space-2); flex: none; }
  }
</style>
