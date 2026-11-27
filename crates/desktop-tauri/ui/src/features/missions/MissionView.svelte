<script lang="ts">
  import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
  import Pause from 'phosphor-svelte/lib/Pause';
  import Play from 'phosphor-svelte/lib/Play';
  import Stop from 'phosphor-svelte/lib/Stop';
  import { actionEffect, blockedNotes } from './actions.ts';
  import ApprovalBand from './ApprovalBand.svelte';
  import type { MissionsController } from './controller.svelte.ts';
  import { attentionMark, attentionOf, bandOffersResume, missionCost, since, stuckTasks } from './derive.ts';
  import { focusById } from './focus.ts';
  import Lanes from './Lanes.svelte';
  import MissionSide from './MissionSide.svelte';
  import StageBar from './StageBar.svelte';
  import StateIcon from '../../lib/ui/StateIcon.svelte';
  import StatusBand from './StatusBand.svelte';
  import StuckBand from './StuckBand.svelte';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { connection } from '../../lib/stores/index.ts';

  interface Props { ctl: MissionsController; now: number }
  let { ctl, now }: Props = $props();

  const CANCEL_ID = 'mission-cancel';
  const CANCEL_CONFIRM_ID = 'mission-cancel-confirm';
  const BACK_ID = 'mission-back';
  const HEAD_NOTES_ID = 'mission-head-notes';

  /** Qué escribe la persona al coordinador: pedir cambios (replanifica) o indicar sin replanificar. */
  type Compose = 'changes' | 'followup';
  let compose = $state<Compose | null>(null);
  let draft = $state('');
  let confirmCancel = $state(false);
  /** En pantallas estrechas carriles y panel se alternan. */
  let narrowPane = $state<'lanes' | 'side'>('lanes');

  const mission = $derived(ctl.detail);
  const mark = $derived(mission ? attentionMark(attentionOf(mission)) : null);
  const stuck = $derived(mission ? stuckTasks(mission).length > 0 && !mission.canceled : false);
  const awaitingApproval = $derived(mission ? mission.stage === 'approval' && !mission.paused && !mission.canceled : false);
  const pause = $derived(ctl.can('pause'));
  const resume = $derived(ctl.can('resume'));
  const cancel = $derived(ctl.can('cancel'));
  const composeAvailable = $derived(compose === 'followup' ? ctl.can('followup') : ctl.can('message'));
  const composeLabel = $derived(compose === 'followup' ? 'Indicación para el coordinador (no replanifica)' : 'Cambios para el coordinador (replanifica)');
  /** Con la franja de estado visible, «Reanudar» vive allí y no se repite en la cabecera. */
  const resumeInBand = $derived(mission ? bandOffersResume(mission) && !awaitingApproval && !stuck : false);
  const headNotes = $derived(
    confirmCancel
      ? [`Al cancelar: ${actionEffect('cancel')}.`]
      : blockedNotes([
        ...(mission?.paused ? (resumeInBand ? [] : [['Reanudar', resume] as const]) : [['Pausar', pause] as const]),
        ['Cancelar', cancel],
      ]),
  );

  function startCompose(kind: Compose): void {
    compose = kind;
    draft = '';
    queueMicrotask(() => document.getElementById('mission-compose')?.focus());
  }

  async function sendCompose(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const ok = compose === 'followup' ? await ctl.followup(draft) : await ctl.message(draft);
    if (ok) compose = null;
  }

  /** Pide confirmación y lleva el foco al botón que la da; el botón de origen desaparece al confirmar. */
  function askCancel(): void {
    confirmCancel = true;
    void focusById(CANCEL_CONFIRM_ID);
  }

  /** Descarta la confirmación y devuelve el foco a «Cancelar». */
  function dismissCancel(): void {
    confirmCancel = false;
    void focusById(CANCEL_ID);
  }

  async function doCancel(): Promise<void> {
    confirmCancel = false;
    void focusById(BACK_ID);
    await ctl.cancel();
  }

  /** «Acciones» de la franja de detención: abre el detalle de la tarea en su sección de acciones. */
  function showActions(taskId: string): void {
    ctl.selectTask(taskId);
    narrowPane = 'side';
    queueMicrotask(() => document.getElementById('task-actions')?.focus());
  }

  function showPlan(): void {
    ctl.side = 'plan';
    narrowPane = 'side';
  }
</script>

{#if !mission}
  <div class="mview mview--loading"><Skeleton lines={6} label="Cargando la misión del servicio" /></div>
{:else}
  <div class="mview" data-sub="detail">
    <header class="mhead" data-role="viewhead">
      <button class="btn" id={BACK_ID} type="button" onclick={() => void ctl.summary()}><CaretLeft size={14} weight="bold" aria-hidden="true" />Resumen</button>
      <div class="mhead__title">
        <h2 class="mhead__objective">{mission.objective}</h2>
        <p class="mhead__meta">
          {#if mark}<span class="mhead__att" data-tone={mark.tone}><StateIcon glyph={mark.glyph} size={12} />{mark.label}</span>{/if}
          <span>{mission.team.name}</span>
          <span class="num">${missionCost(mission).toFixed(2)}</span>
          <span>movida {since(now, Math.max(mission.updated_at, mission.created_at))}</span>
          {#if !connection.online}<span class="mhead__off">sin servicio</span>{/if}
        </p>
        {#if headNotes.length > 0}<p class="mhead__why" id={HEAD_NOTES_ID}>{headNotes.join(' · ')}</p>{/if}
      </div>
      <div class="mhead__actions">
        {#if mission.paused}
          {#if !resumeInBand}
            <button class="btn" type="button" disabled={ctl.busy || !resume.allowed} onclick={() => void ctl.resume()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
          {/if}
        {:else}
          <button class="btn" type="button" disabled={ctl.busy || !pause.allowed} onclick={() => void ctl.pause()}><Pause size={14} weight="bold" aria-hidden="true" />Pausar</button>
        {/if}
        {#if confirmCancel}
          <button class="btn btn--danger" id={CANCEL_CONFIRM_ID} type="button" disabled={ctl.busy} aria-describedby={HEAD_NOTES_ID} onclick={() => void doCancel()}>Confirmar cancelación</button>
          <button class="btn" type="button" onclick={dismissCancel}>No cancelar</button>
        {:else}
          <button class="btn btn--danger" id={CANCEL_ID} type="button" disabled={ctl.busy || !cancel.allowed} onclick={askCancel}><Stop size={14} weight="fill" aria-hidden="true" />Cancelar</button>
        {/if}
      </div>
    </header>

    <StageBar {mission} {now} />

    {#if awaitingApproval}
      <ApprovalBand {ctl} onplan={showPlan} onchanges={() => startCompose('changes')} />
    {:else if stuck}
      <StuckBand {ctl} onactions={showActions} />
    {:else}
      <StatusBand {ctl} onchanges={() => startCompose('changes')} onfollowup={() => startCompose('followup')} />
    {/if}

    {#if compose}
      <form class="compose pane" onsubmit={sendCompose}>
        <label class="compose__label" for="mission-compose">{composeLabel}</label>
        <textarea id="mission-compose" class="field" rows="3" bind:value={draft} placeholder="Escribe lo que quieres que cambie o aclare" required></textarea>
        <div class="compose__actions">
          <button class="btn btn--primary" type="submit" disabled={ctl.busy || draft.trim() === '' || !composeAvailable.allowed}>Enviar</button>
          <button class="btn" type="button" onclick={() => (compose = null)}>Cancelar</button>
          {#if !composeAvailable.allowed}<span class="compose__why">{composeAvailable.why}</span>{/if}
        </div>
      </form>
    {/if}

    <div class="mseg" data-role="seg" role="group" aria-label="Mostrar">
      <button class="btn" type="button" aria-pressed={narrowPane === 'lanes'} onclick={() => (narrowPane = 'lanes')}>Carriles</button>
      <button class="btn" type="button" aria-pressed={narrowPane === 'side'} onclick={() => (narrowPane = 'side')}>Panel{ctl.pending.length > 0 ? ` (${ctl.pending.length})` : ''}</button>
    </div>

    <div class="mbody" data-role="split" data-slot="mis-split" data-pane={narrowPane}>
      <div class="mbody__lanes"><Lanes {mission} selected={ctl.taskId} active={ctl.active} {now} onselect={(id) => ctl.selectTask(id)} /></div>
      <div class="mbody__side"><MissionSide {ctl} {mission} {now} /></div>
    </div>
  </div>
{/if}

<style>
  @layer components {
    .mview { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-4) var(--space-5); container-type: inline-size; }
    .mview--loading { padding: var(--space-5); }
    .mhead { display: flex; align-items: flex-start; gap: var(--space-3); flex-wrap: wrap; }
    .mhead__title { flex: 1 1 320px; min-width: 0; display: grid; gap: 4px; }
    .mhead__objective { font-size: var(--fs-5); line-height: var(--lh-tight); text-wrap: balance; overflow-wrap: anywhere; }
    .mhead__meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .mhead__att { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; }
    .mhead__att[data-tone='good'] { color: var(--ok); }
    .mhead__att[data-tone='busy'] { color: var(--accent-text); }
    .mhead__att[data-tone='warn'] { color: var(--warn); }
    .mhead__att[data-tone='bad'] { color: var(--danger); }
    .mhead__off { color: var(--warn); }
    .mhead__why { font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .mhead__actions { display: flex; gap: var(--space-2); flex-wrap: wrap; }
    .compose { gap: var(--space-2); padding: var(--space-3); }
    .compose__label { font-size: var(--fs-2); font-weight: 600; }
    .compose textarea { resize: vertical; font: inherit; }
    .compose__actions { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
    .compose__why { font-size: var(--fs-1); color: var(--fg-muted); }
    .mseg { display: none; gap: var(--space-2); }
    .mseg .btn[aria-pressed='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); }
    .mbody { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 3fr) minmax(300px, 2fr); gap: var(--space-4); }
    .mbody__lanes, .mbody__side { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
    .mbody__lanes > :global(*), .mbody__side > :global(*) { flex: 1; min-height: 0; }
    @container (max-width: 860px) {
      .mseg { display: flex; }
      .mbody { grid-template-columns: minmax(0, 1fr); }
      .mbody[data-pane='lanes'] .mbody__side, .mbody[data-pane='side'] .mbody__lanes { display: none; }
    }
  }
</style>
