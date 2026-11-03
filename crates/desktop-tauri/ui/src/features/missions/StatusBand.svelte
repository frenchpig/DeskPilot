<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import FlagCheckered from 'phosphor-svelte/lib/FlagCheckered';
  import Pause from 'phosphor-svelte/lib/Pause';
  import PaperPlaneTilt from 'phosphor-svelte/lib/PaperPlaneTilt';
  import Pencil from 'phosphor-svelte/lib/Pencil';
  import Play from 'phosphor-svelte/lib/Play';
  import { actionEffect, blockedNotes } from './actions.ts';
  import Band from './Band.svelte';
  import type { MissionsController } from './controller.svelte.ts';
  import { clip } from './derive.ts';
  import { focusById } from './focus.ts';
  import ReportFull from './ReportFull.svelte';

  interface Props { ctl: MissionsController; onchanges: () => void; onfollowup: () => void }
  let { ctl, onchanges, onfollowup }: Props = $props();

  const NOTES_ID = 'status-band-notes';
  const ACCEPT_ID = 'mission-accept';
  const ACCEPT_CONFIRM_ID = 'mission-accept-confirm';

  /** Misión para la que se pidió confirmar el cierre; así el aviso no pasa a otra misión al cambiar de vista. */
  let confirmFor = $state<string | null>(null);

  const mission = $derived(ctl.detail);
  const done = $derived(mission?.stage === 'done' && !mission.canceled);
  const reviewing = $derived(mission?.stage === 'reviewing' && mission.paused && Boolean(mission.report));
  const accept = $derived(ctl.can('accept'));
  const followup = $derived(ctl.can('followup'));
  const resume = $derived(ctl.can('resume'));
  const message = $derived(ctl.can('message'));
  const confirming = $derived(Boolean(mission) && confirmFor === mission?.id && reviewing && accept.allowed);
  const reviewNotes = $derived(
    confirming
      ? [`Al cerrar: ${actionEffect('accept')}.`]
      : blockedNotes(ctl.followupSupported
        ? [['Aceptar y cerrar', accept], ['Indicar al coordinador', followup], ['Reanudar', resume]]
        : [['Replanificar', message], ['Reanudar', resume]]),
  );
  const pausedNotes = $derived(blockedNotes([['Reanudar', resume]]));

  function askAccept(): void {
    confirmFor = mission?.id ?? null;
    void focusById(ACCEPT_CONFIRM_ID);
  }

  function dismissAccept(): void {
    confirmFor = null;
    void focusById(ACCEPT_ID);
  }

  async function confirmAccept(): Promise<void> {
    confirmFor = null;
    await ctl.accept();
  }
</script>

{#if mission && done && mission.report}
  <Band tone="good" label="Informe final">
    {#snippet icon()}<FlagCheckered size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>Misión lista</strong>
    <span class="band__detail">{clip(mission.report, 320)}</span>
    <ReportFull report={mission.report} max={320} />
  </Band>
{:else if mission && reviewing}
  <Band label="Revisión pausada" notes={reviewNotes} notesId={NOTES_ID}>
    {#snippet icon()}<Pause size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>El coordinador pide más trabajo</strong>
    <span class="band__detail">{clip(mission.report ?? '', 320)}</span>
    <ReportFull report={mission.report ?? ''} max={320} />
    {#snippet actions()}
      {#if ctl.followupSupported}
        {#if confirming}
          <button class="btn btn--primary" id={ACCEPT_CONFIRM_ID} type="button" disabled={ctl.busy} aria-describedby={NOTES_ID} onclick={() => void confirmAccept()}><Check size={14} weight="bold" aria-hidden="true" />Confirmar cierre</button>
          <button class="btn" type="button" onclick={dismissAccept}>No cerrar</button>
        {:else}
          <button class="btn btn--primary" id={ACCEPT_ID} type="button" disabled={ctl.busy || !accept.allowed} onclick={askAccept}><Check size={14} weight="bold" aria-hidden="true" />Aceptar y cerrar</button>
          <button class="btn" type="button" disabled={ctl.busy || !followup.allowed} onclick={onfollowup}><PaperPlaneTilt size={14} aria-hidden="true" />Indicar al coordinador</button>
        {/if}
      {:else}
        <button class="btn btn--primary" type="button" disabled={ctl.busy || !message.allowed} onclick={onchanges}><Pencil size={14} aria-hidden="true" />Replanificar</button>
      {/if}
      {#if !confirming}
        <button class="btn" type="button" disabled={ctl.busy || !resume.allowed} onclick={() => void ctl.resume()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
      {/if}
    {/snippet}
  </Band>
{:else if mission && mission.paused && !mission.canceled && mission.stage !== 'done'}
  <Band tone="muted" label="Misión pausada" notes={pausedNotes}>
    {#snippet icon()}<Pause size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>Misión pausada</strong>
    <span class="band__detail">No se despachan encargos nuevos; los turnos en marcha terminan.{mission.report ? ` ${clip(mission.report, 200)}` : ''}</span>
    {#if mission.report}<ReportFull report={mission.report} max={200} />{/if}
    {#snippet actions()}
      <button class="btn btn--primary" type="button" disabled={ctl.busy || !resume.allowed} onclick={() => void ctl.resume()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
    {/snippet}
  </Band>
{/if}
