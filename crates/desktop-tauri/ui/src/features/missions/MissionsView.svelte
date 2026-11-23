<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import X from 'phosphor-svelte/lib/X';
  import { connection, missions, rt } from '../../lib/stores/index.ts';
  import { nowSecs } from './clock.ts';
  import { missionsUi as ctl } from './controller.svelte.ts';
  import MissionForm from './MissionForm.svelte';
  import MissionsOverview from './MissionsOverview.svelte';
  import MissionView from './MissionView.svelte';
  import TeamEditor from './TeamEditor.svelte';
  import TeamsList from './TeamsList.svelte';

  /** Cada cuánto se refrescan las horas relativas («hace 5m»). */
  const CLOCK_MS = 15_000;

  let ready = $state(rt().ipc.kind !== 'mock');
  let now = $state(nowSecs());
  const page = $derived(ctl.page);
  const status = $derived(
    ctl.error ? { tone: 'danger', text: ctl.error }
    : ctl.notice ? { tone: 'warn', text: ctl.notice }
    : ctl.busy ? { tone: 'info', text: 'Enviando al servicio…' }
    : !connection.online ? { tone: 'muted', text: 'Sin conexión con el servicio de misiones: se reintenta sola.' }
    : null,
  );

  /** El tablero que empuja el núcleo alimenta la vista mientras está abierta. */
  $effect(() => {
    const board = missions.board;
    if (board && ready) untrack(() => ctl.absorb(board));
  });

  /** Las horas relativas avanzan con el reloj y con cada cambio de la misión abierta. */
  $effect(() => {
    void ctl.detail;
    void ctl.rows;
    now = nowSecs();
  });

  onMount(() => {
    const timer = setInterval(() => (now = nowSecs()), CLOCK_MS);
    const ipc = rt().ipc;
    if (ipc.kind === 'mock') {
      void import('./mock.ts').then(async (m) => {
        m.installMissionsMock(ipc as Parameters<typeof m.installMissionsMock>[0]);
        ready = true;
        await ctl.refresh();
      });
    }
    return () => clearInterval(timer);
  });

  onDestroy(() => void ctl.leave());

  const typing = (target: EventTarget | null): boolean => target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);

  /** `n` crea una misión, `e` abre los equipos y Esc vuelve un nivel (como en la TUI). */
  function onkeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (page.kind === 'summary' && e.key === 'n') {
      e.preventDefault();
      void ctl.newMission();
    } else if (page.kind === 'summary' && e.key === 'e') {
      e.preventDefault();
      void ctl.showTeams();
    } else if (e.key === 'Escape') {
      if (page.kind === 'team-edit') void ctl.showTeams();
      else if (page.kind !== 'summary') void ctl.summary();
      else return;
      e.preventDefault();
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="mv" data-view="mis" data-page={page.kind}>
  <h2 class="sr-only">Misiones</h2>
  {#if status}
    <div class="mv__status" data-tone={status.tone} role={status.tone === 'danger' ? 'alert' : 'status'}>
      <span>{status.text}</span>
      {#if ctl.error}<button class="btn btn--icon" type="button" aria-label="Descartar el aviso" onclick={() => (ctl.error = null)}><X size={14} aria-hidden="true" /></button>{/if}
    </div>
  {/if}
  {#if !ready || page.kind === 'summary'}
    <MissionsOverview {ctl} {now} />
  {:else if page.kind === 'mission'}
    <MissionView {ctl} {now} />
  {:else if page.kind === 'teams'}
    <TeamsList {ctl} />
  {:else if page.kind === 'team-edit'}
    {#key page.team.id}<TeamEditor {ctl} initial={page.team} isNew={page.isNew} />{/key}
  {:else}
    <MissionForm {ctl} />
  {/if}
</div>

<style>
  @layer components {
    .mv { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .mv__status { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-5); font-size: var(--fs-2); color: var(--fg-muted); background: var(--surface-2); border-bottom: 1px solid var(--line); }
    .mv__status[data-tone='danger'] { color: var(--danger); background: color-mix(in srgb, var(--danger) 9%, var(--surface-2)); }
    .mv__status[data-tone='warn'] { color: var(--warn); }
    .mv__status[data-tone='info'] { color: var(--info); }
  }
</style>
