<script lang="ts">
  import Plus from 'phosphor-svelte/lib/Plus';
  import UsersThree from 'phosphor-svelte/lib/UsersThree';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { MissionsController } from './controller.svelte.ts';
  import { ago, attentionMark, summaryOrder } from './derive.ts';
  import { flip } from '../../lib/motion/flip.ts';
  import StateIcon from '../../lib/ui/StateIcon.svelte';
  import { STAGE_LABEL } from './model.ts';

  interface Props { ctl: MissionsController; now: number }
  let { ctl, now }: Props = $props();

  const rows = $derived(summaryOrder(ctl.rows));
  const live = $derived(ctl.rows.filter((r) => r.attention !== 'done' && r.attention !== 'canceled').length);
</script>

<section class="ov" data-sub="overview" aria-labelledby="ov-title">
  <header class="ov__head" data-role="viewhead">
    <h2 id="ov-title" class="ov__title">Misiones</h2>
    <p class="ov__count num" aria-live="polite">{ctl.rows.length} en total · {live} en marcha</p>
    <div class="ov__actions">
      <button class="btn" type="button" onclick={() => void ctl.showTeams()}><UsersThree size={14} aria-hidden="true" />Equipos<span class="kbd" aria-hidden="true">E</span></button>
      <button class="btn btn--primary" type="button" onclick={() => void ctl.newMission()}><Plus size={14} weight="bold" aria-hidden="true" />Nueva misión<span class="kbd" aria-hidden="true">N</span></button>
    </div>
  </header>

  {#if !ctl.loaded}
    <Skeleton lines={5} label="Cargando las misiones" />
  {:else if rows.length === 0}
    <div class="ov__empty" data-role="empty">
      <p class="ov__empty-title">No hay misiones todavía</p>
      <p>Una misión reparte un objetivo entre los proyectos y agentes de un equipo, alinea sus planes y te pide aprobación antes de ejecutar.</p>
      <button class="btn btn--primary" type="button" onclick={() => void ctl.newMission()}><Plus size={14} weight="bold" aria-hidden="true" />Crear la primera misión</button>
    </div>
  {:else}
    <div class="ov__scroll" data-role="viewbody">
      <table class="ov__table" data-role="table">
        <caption class="sr-only">Misiones, las que necesitan tu atención primero</caption>
        <thead>
          <tr><th scope="col">Estado</th><th scope="col">Objetivo</th><th scope="col">Equipo</th><th scope="col">Etapa</th><th scope="col">Progreso</th><th scope="col" class="r">Costo</th><th scope="col" class="r">Movida</th></tr>
        </thead>
        <tbody use:flip={rows.map((r) => r.id).join()}>
          {#each rows as r (r.id)}
            {@const mark = attentionMark(r.attention)}
            {@const pct = r.total === 0 ? 0 : Math.round((r.done * 100) / r.total)}
            <tr class="row" data-flip={r.id} data-attention={r.attention}>
              <td><span class="row__state" data-tone={mark.tone}><StateIcon glyph={mark.glyph} size={13} />{mark.label}</span></td>
              <td class="row__objective"><button class="row__open" type="button" onclick={() => void ctl.open(r.id)}>{r.objective}</button></td>
              <td class="row__muted">{r.team}</td>
              <td class="row__muted">{STAGE_LABEL[r.stage]}</td>
              <td><span class="meter bar" aria-hidden="true" style:--p={pct / 100}><span class="meter__bar bar__fill"></span></span><span class="num row__muted"> {r.done}/{r.total}</span><span class="sr-only"> tareas hechas</span></td>
              <td class="r num row__muted">${r.cost_usd.toFixed(2)}</td>
              <td class="r row__muted num">{ago(now, r.updated_at)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  @layer components {
    .ov { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-5); }
    .ov__head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); }
    .ov__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .ov__count { font-size: var(--fs-2); color: var(--fg-muted); }
    .ov__actions { display: flex; gap: var(--space-2); margin-left: auto; }
    .ov__empty { display: grid; gap: var(--space-3); justify-items: start; max-width: 60ch; padding: var(--space-5) 0; font-size: var(--fs-3); color: var(--fg-muted); line-height: var(--lh-body); }
    .ov__empty-title { font-size: var(--fs-4); font-weight: 600; color: var(--fg); }
    .ov__scroll { flex: 1; min-height: 0; overflow: auto; }
    .ov__table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: var(--fs-2); }
    th { position: sticky; top: 0; z-index: 1; padding: var(--space-2) var(--space-3); text-align: left; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); background: var(--pane-bg); border-bottom: 1px solid var(--line-strong); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); white-space: nowrap; }
    td { padding: var(--space-3); border-bottom: 1px solid var(--line); vertical-align: middle; }
    .r { text-align: right; }
    .row:hover td { background: var(--hover-overlay); }
    .row__state { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; white-space: nowrap; color: var(--fg-muted); }
    .row__state[data-tone='good'] { color: var(--ok); }
    .row__state[data-tone='busy'] { color: var(--accent-text); }
    .row__state[data-tone='warn'] { color: var(--warn); }
    .row__state[data-tone='bad'] { color: var(--danger); }
    .row__objective { width: 38%; }
    .row__open { display: block; width: 100%; text-align: left; font-weight: 600; font-size: var(--fs-3); color: var(--fg); overflow-wrap: anywhere; }
    .row__open:hover { color: var(--accent-text); }
    .row__muted { color: var(--fg-muted); white-space: nowrap; }
    .meter { --bar-color: var(--accent); display: inline-block; vertical-align: middle; width: 64px; height: 6px; border-radius: var(--chip-radius); }
    @media (max-width: 900px) { .ov__table :is(th, td):nth-child(3), .ov__table :is(th, td):nth-child(4) { display: none; } }
  }
</style>
