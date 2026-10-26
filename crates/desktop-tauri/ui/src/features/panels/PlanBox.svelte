<script lang="ts">
  import ArrowRight from 'phosphor-svelte/lib/ArrowRight';
  import Check from 'phosphor-svelte/lib/Check';
  import Circle from 'phosphor-svelte/lib/Circle';
  import type { PlanPanel } from '../../lib/types.ts';

  let { plan }: { plan: PlanPanel } = $props();

  const STATUS_TEXT = { done: 'hecho', active: 'en curso', pending: 'pendiente' } as const;
  const doneCount = $derived(plan.steps.filter((s) => s.status === 'done').length);
</script>

<div class="plan">
  <p class="plan__title">{plan.title} <span class="plan__count num">{doneCount} de {plan.steps.length}</span></p>
  {#if plan.steps.length === 0}<p class="plan__empty">Todavía no hay un plan. El agente lo propondrá en modo plan.</p>{/if}
  <ol class="plan__steps">
    {#each plan.steps as step}
      <li class="step" data-status={step.status}>
        <span class="step__icon">
          {#if step.status === 'done'}<Check size={14} weight="bold" aria-hidden="true" />
          {:else if step.status === 'active'}<ArrowRight size={14} weight="bold" aria-hidden="true" />
          {:else}<Circle size={14} aria-hidden="true" />{/if}
        </span>
        <span class="step__text">{step.text}<span class="sr-only"> ({STATUS_TEXT[step.status]})</span></span>
      </li>
    {/each}
  </ol>
</div>

<style>
  @layer components {
    .plan__title { font-size: var(--fs-2); font-weight: 600; display: flex; justify-content: space-between; gap: var(--space-2); }
    .plan__empty { margin-top: var(--space-2); font-size: var(--fs-2); color: var(--fg-muted); }
    .plan__count { font-weight: 400; color: var(--fg-muted); }
    .plan__steps { display: grid; gap: 2px; margin-top: var(--space-2); }
    .step { display: flex; gap: var(--space-2); align-items: flex-start; padding: 3px 0; font-size: var(--fs-2); color: var(--fg-muted); }
    .step__icon { display: inline-flex; margin-top: 3px; flex: none; }
    .step[data-status='done'] { color: var(--fg-muted); }
    .step[data-status='done'] .step__icon { color: var(--ok); }
    .step[data-status='done'] .step__text { text-decoration: line-through; text-decoration-color: var(--line-strong); }
    .step[data-status='active'] { color: var(--fg); font-weight: 600; }
    .step[data-status='active'] .step__icon { color: var(--accent-text); }
  }
</style>
