<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import { ago, stageSince } from './derive.ts';
  import { STAGE_LABEL, STAGES, type Mission } from './model.ts';

  interface Props { mission: Mission; now: number }
  let { mission, now }: Props = $props();

  const current = $derived(Math.max(0, STAGES.indexOf(mission.stage)));
</script>

<ol class="stages" aria-label="Etapas de la misión">
  {#each STAGES as stage, i}
    {@const at = i === current ? stageSince(mission, stage) : null}
    <li class="stage" data-state={i < current ? 'done' : i === current ? 'current' : 'next'} aria-current={i === current ? 'step' : undefined}>
      <span class="stage__mark">{#if i < current}<Check size={11} weight="bold" aria-hidden="true" />{:else}<span class="num">{i + 1}</span>{/if}</span>
      <span class="stage__label">{STAGE_LABEL[stage]}</span>
      {#if at !== null}<span class="stage__age num">{ago(now, at)}</span>{/if}
      <span class="sr-only">{i < current ? ', completada' : i === current ? ', etapa actual' : ', pendiente'}</span>
    </li>
  {/each}
</ol>

<style>
  @layer components {
    .stages { display: flex; align-items: center; gap: 0; min-width: 0; overflow-x: auto; scrollbar-width: none; padding: var(--space-1) 0; }
    .stage { position: relative; display: flex; align-items: center; gap: 6px; flex: none; padding-right: var(--space-4); font-size: var(--fs-1); color: var(--fg-subtle); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .stage:not(:last-child)::after { content: ''; position: absolute; right: var(--space-1); top: 50%; width: calc(var(--space-4) - var(--space-2)); height: 1px; background: var(--line-strong); }
    .stage[data-state='done']:not(:last-child)::after { background: var(--accent); opacity: 0.7; }
    .stage__mark { display: inline-grid; place-items: center; width: 18px; height: 18px; flex: none; font-size: 10px; border: 1px solid var(--line-strong); border-radius: var(--status-radius, 50%); }
    .stage[data-state='done'] { color: var(--fg-muted); }
    .stage[data-state='done'] .stage__mark { color: var(--accent-fg, var(--bg)); background: var(--accent); border-color: var(--accent); }
    .stage[data-state='current'] { color: var(--fg); font-weight: 600; }
    .stage[data-state='current'] .stage__mark { color: var(--accent-text); border-color: var(--accent); background: var(--accent-soft); }
    .stage__age { color: var(--fg-muted); font-weight: 400; }
  }
</style>
