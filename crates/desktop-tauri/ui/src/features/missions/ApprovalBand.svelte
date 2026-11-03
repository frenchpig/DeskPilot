<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import Diamond from 'phosphor-svelte/lib/Diamond';
  import FileText from 'phosphor-svelte/lib/FileText';
  import Pencil from 'phosphor-svelte/lib/Pencil';
  import { blockedNotes } from './actions.ts';
  import Band from './Band.svelte';
  import type { MissionsController } from './controller.svelte.ts';

  interface Props { ctl: MissionsController; onplan: () => void; onchanges: () => void }
  let { ctl, onplan, onchanges }: Props = $props();

  const mission = $derived(ctl.detail);
  const approve = $derived(ctl.can('approve'));
  const notes = $derived(blockedNotes([['Aprobar', approve]]));
</script>

{#if mission}
  <Band label="Aprobación pendiente" {notes}>
    {#snippet icon()}<Diamond size={16} weight="bold" aria-hidden="true" />{/snippet}
    <strong>El plan v{mission.version} espera tu aprobación</strong>
    <span class="band__detail">Revísalo antes de aprobar: al aprobar los agentes empiezan a escribir en sus carpetas.</span>
    {#snippet actions()}
      <button class="btn" type="button" onclick={onplan}><FileText size={14} aria-hidden="true" />Ver plan</button>
      <button class="btn btn--primary" type="button" disabled={ctl.busy || !approve.allowed} onclick={() => void ctl.approve()}><Check size={14} weight="bold" aria-hidden="true" />Aprobar</button>
      <button class="btn" type="button" onclick={onchanges}><Pencil size={14} aria-hidden="true" />Pedir cambios</button>
    {/snippet}
  </Band>
{/if}
