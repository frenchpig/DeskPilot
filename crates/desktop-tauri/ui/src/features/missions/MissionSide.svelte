<script lang="ts">
  import Markdown from '../../lib/md/Markdown.svelte';
  import ArtifactViewer from './ArtifactViewer.svelte';
  import type { MissionsController, Side } from './controller.svelte.ts';
  import { planMarkdown } from './derive.ts';
  import EventFeed from './EventFeed.svelte';
  import type { Mission } from './model.ts';
  import PendingCard from './PendingCard.svelte';
  import TaskDetail from './TaskDetail.svelte';

  interface Props { ctl: MissionsController; mission: Mission; now: number }
  let { ctl, mission, now }: Props = $props();

  const TABS: { id: Exclude<Side, 'artifact'>; label: string }[] = [
    { id: 'feed', label: 'Eventos' },
    { id: 'task', label: 'Tarea' },
    { id: 'plan', label: 'Plan' },
  ];
  const tab = $derived(ctl.side === 'artifact' ? 'task' : ctl.side);
  const task = $derived(ctl.selectedTask);

  /** Flechas entre pestañas, como en un `tablist` nativo. */
  function onkeydown(e: KeyboardEvent): void {
    const i = TABS.findIndex((t) => t.id === tab);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length].id;
    ctl.side = next;
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  }
</script>

<div class="side">
  {#if ctl.pending.length > 0}
    <section class="side__cards" aria-label="Permisos y preguntas pendientes">
      {#each ctl.pending as pending, i (pending.request_id)}
        <PendingCard {ctl} {mission} {pending} index={i} total={ctl.pending.length} chosen={i === ctl.card} />
      {/each}
    </section>
  {/if}
  <section class="side__main pane" aria-label="Detalle de la misión">
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="side__tabs pane__title" role="tablist" aria-label="Panel de la misión" {onkeydown}>
      {#each TABS as t}
        <button class="side__tab" type="button" role="tab" id="mtab-{t.id}" data-tab={t.id} aria-selected={tab === t.id} aria-controls="mpanel" tabindex={tab === t.id ? 0 : -1} onclick={() => { ctl.side = t.id; if (t.id !== 'task') ctl.artifact = null; }}>{t.label}</button>
      {/each}
    </div>
    <div class="side__panel pane__body" id="mpanel" role="tabpanel" aria-labelledby="mtab-{tab}">
      {#if tab === 'feed'}
        <EventFeed {mission} live={ctl.live} tools={ctl.tools} {now} ontools={(on) => (ctl.tools = on)} />
      {:else if tab === 'plan'}
        <Markdown source={planMarkdown(mission)} />
      {:else if ctl.side === 'artifact' && ctl.artifact}
        <ArtifactViewer missionId={mission.id} artifactId={ctl.artifact.id} name={ctl.artifact.name} onclose={() => (ctl.side = 'task')} />
      {:else if task}
        <TaskDetail {ctl} {mission} {task} live={ctl.live[task.id] ?? []} running={ctl.active.includes(task.id)} {now} onselect={(id) => ctl.selectTask(id)} onartifact={(id, name) => ctl.openArtifact(id, name)} />
      {:else}
        <p class="side__hint">Elige una tarea en los carriles para ver su detalle.</p>
      {/if}
    </div>
  </section>
</div>

<style>
  @layer components {
    .side { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; }
    .side__cards { display: grid; gap: var(--space-2); max-height: 55%; overflow-y: auto; flex: none; }
    .side__main { flex: 1; min-height: 0; }
    .side__tabs { gap: var(--space-1); justify-content: flex-start; }
    .side__tab { position: relative; height: 100%; min-height: 31px; padding: 0 var(--space-3); font: inherit; color: var(--fg-muted); text-transform: inherit; letter-spacing: inherit; }
    .side__tab[aria-selected='true'] { color: var(--fg); }
    .side__tab[aria-selected='true']::after { content: ''; position: absolute; left: var(--space-2); right: var(--space-2); bottom: -1px; height: 2px; background: var(--accent); }
    .side__hint { font-size: var(--fs-2); color: var(--fg-muted); }
  }
</style>
