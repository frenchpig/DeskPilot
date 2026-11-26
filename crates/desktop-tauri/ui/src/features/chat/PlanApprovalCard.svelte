<script lang="ts">
  import ListChecks from 'phosphor-svelte/lib/ListChecks';
  import Markdown from '../../lib/md/Markdown.svelte';
  import type { AgentKind, Interaction } from '../../lib/types.ts';
  import { resolvePermission } from './actions.ts';
  import { cardKey } from './card-keys.ts';
  import DenyReasonDialog from './DenyReasonDialog.svelte';
  import { extras } from './extras.svelte.ts';
  import { offeredModes, permissionView, planText } from './interactions.ts';

  interface Props { interaction: Interaction; session: string; agent: AgentKind; pending: number }
  let { interaction, session, agent, pending }: Props = $props();

  let asking = $state(false);
  let busy = $state(false);

  const view = $derived(permissionView(interaction));
  const modes = $derived(offeredModes(extras.of(session).permissionModes));
  const approveMode = $derived(view.approveMode ?? modes[0] ?? (agent === 'cursor' ? 'default' : null));
  const canApprove = $derived(true);
  const titleId = $derived(`plan-${interaction.id}`);

  async function send(choice: Parameters<typeof resolvePermission>[1]): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await resolvePermission(interaction, choice);
    } finally {
      busy = false;
    }
  }

  function approve(mode: string | null): void {
    if (mode) void send({ kind: 'plan', mode });
    else void send({ kind: 'allow' });
  }

  function reject(): void {
    void send({ kind: 'deny' });
  }

  /** Y aprueba; E aprueba aceptando ediciones; M aprueba en modo manual; D pide cambios; N rechaza. */
  function onkeydown(e: KeyboardEvent): void {
    if (busy) return;
    const key = cardKey(e);
    if (!key) return;
    const act =
      key === 'y' && canApprove ? () => approve(approveMode)
      : key === 'e' && canApprove && modes.includes('acceptEdits') ? () => approve('acceptEdits')
      : key === 'm' && canApprove && modes.includes('default') ? () => approve('default')
      : key === 'd' && canApprove ? () => { asking = true; }
      : key === 'n' ? reject
      : null;
    if (!act) return;
    e.preventDefault();
    act();
  }
</script>

<svelte:window {onkeydown} />

<section class="plan pop" data-role="plan" role="group" aria-labelledby={titleId} data-kind="plan">
  <p class="sr-only" role="alert">El agente propone un plan. {canApprove ? 'Y aprueba, D pide cambios y N rechaza.' : 'N lo rechaza.'}</p>
  <header class="plan__head">
    <ListChecks size={18} weight="fill" aria-hidden="true" />
    <h3 id={titleId} class="plan__title">Plan propuesto</h3>
    {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} más en espera</span>{/if}
  </header>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="plan__body" tabindex="0" role="region" aria-label="Texto del plan"><Markdown source={planText(view)} /></div>
  <div class="plan__actions" data-role="actions">
    {#if canApprove}
      <button class="btn btn--primary" type="button" disabled={approveMode === null || busy} aria-busy={busy} title={approveMode ? `Aprobar y pasar al modo ${approveMode}` : 'Ningún modo disponible para aprobar planes'} onclick={() => approve(approveMode)}>Aprobar <span class="kbd">Y</span></button>
      {#if modes.includes('acceptEdits')}<button class="btn" type="button" disabled={busy} aria-busy={busy} onclick={() => approve('acceptEdits')}>Aprobar · aceptar ediciones <span class="kbd">E</span></button>{/if}
      {#if modes.includes('default')}<button class="btn" type="button" disabled={busy} aria-busy={busy} onclick={() => approve('default')}>Aprobar · manual <span class="kbd">M</span></button>{/if}
      <button class="btn" type="button" disabled={busy} onclick={() => (asking = true)}>Pedir cambios… <span class="kbd">D</span></button>
    {/if}
    <button class="btn btn--danger" type="button" disabled={busy} aria-busy={busy} onclick={reject}>Rechazar <span class="kbd">N</span></button>
    {#if busy}<span role="status">Enviando…</span>{/if}
  </div>
  {#if canApprove && approveMode === null}<p class="plan__warn" role="status">Ningún modo para aprobar planes (default, acceptEdits, auto) está disponible en este perfil.</p>{/if}
</section>

{#if asking}
  <DenyReasonDialog tool="ExitPlanMode" plan onsubmit={(reason) => { asking = false; void resolvePermission(interaction, { kind: 'deny', reason }); }} oncancel={() => (asking = false)} />
{/if}

<style>
  @layer components {
    .plan { margin: 0 var(--space-4) var(--space-3); padding: var(--space-3) var(--space-4); background: var(--surface-2); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: var(--pane-shadow); display: flex; flex-direction: column; max-height: min(40vh, 480px); }
    .plan__head { flex: none; display: flex; align-items: center; gap: var(--space-2); color: var(--info); }
    .plan__title { flex: 1; font-size: var(--fs-3); color: var(--fg); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .plan__body { flex: 1; min-height: 0; margin-top: var(--space-2); overflow-y: auto; padding-right: var(--space-2); }
    .plan__actions { flex: none; display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-3); }
    .plan__actions .kbd { margin-left: 2px; }
    .plan__warn { flex: none; margin-top: var(--space-2); font-size: var(--fs-1); color: var(--warn); }
  }
</style>
