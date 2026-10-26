<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import FlagCheckered from 'phosphor-svelte/lib/FlagCheckered';
  import Pause from 'phosphor-svelte/lib/Pause';
  import PaperPlaneTilt from 'phosphor-svelte/lib/PaperPlaneTilt';
  import Pencil from 'phosphor-svelte/lib/Pencil';
  import Play from 'phosphor-svelte/lib/Play';
  import Band from './Band.svelte';
  import type { MissionsController } from './controller.svelte.ts';
  import { clip } from './derive.ts';

  interface Props { ctl: MissionsController; onchanges: () => void; onfollowup: () => void }
  let { ctl, onchanges, onfollowup }: Props = $props();

  const mission = $derived(ctl.detail);
  const done = $derived(mission?.stage === 'done' && !mission.canceled);
  const reviewing = $derived(mission?.stage === 'reviewing' && mission.paused && Boolean(mission.report));
  const accept = $derived(ctl.can('accept'));
  const followup = $derived(ctl.can('followup'));
  const resume = $derived(ctl.can('resume'));
  const message = $derived(ctl.can('message'));
</script>

{#if mission && done && mission.report}
  <Band tone="good" label="Informe final">
    {#snippet icon()}<FlagCheckered size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>Misión lista</strong>
    <span class="band__detail">{clip(mission.report, 320)}</span>
  </Band>
{:else if mission && reviewing}
  <Band label="Revisión pausada">
    {#snippet icon()}<Pause size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>El coordinador pide más trabajo</strong>
    <span class="band__detail">{clip(mission.report ?? '', 320)}</span>
    {#snippet actions()}
      {#if ctl.followupSupported}
        <button class="btn btn--primary" type="button" disabled={ctl.busy || !accept.allowed} title={accept.why || undefined} onclick={() => void ctl.accept()}><Check size={14} weight="bold" aria-hidden="true" />Aceptar y cerrar</button>
        <button class="btn" type="button" disabled={ctl.busy || !followup.allowed} title={followup.why || undefined} onclick={onfollowup}><PaperPlaneTilt size={14} aria-hidden="true" />Indicar al coordinador</button>
      {:else}
        <button class="btn btn--primary" type="button" disabled={ctl.busy || !message.allowed} title={message.why || undefined} onclick={onchanges}><Pencil size={14} aria-hidden="true" />Replanificar</button>
      {/if}
      <button class="btn" type="button" disabled={ctl.busy || !resume.allowed} title={resume.why || undefined} onclick={() => void ctl.resume()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
    {/snippet}
  </Band>
{:else if mission && mission.paused && !mission.canceled && mission.stage !== 'done'}
  <Band tone="muted" label="Misión pausada">
    {#snippet icon()}<Pause size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>Misión pausada</strong>
    <span class="band__detail">No se despachan encargos nuevos; los turnos en marcha terminan.{mission.report ? ` ${clip(mission.report, 200)}` : ''}</span>
    {#snippet actions()}
      <button class="btn btn--primary" type="button" disabled={ctl.busy || !resume.allowed} onclick={() => void ctl.resume()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
    {/snippet}
  </Band>
{/if}
