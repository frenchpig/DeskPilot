<script lang="ts">
  import {
    countsOf, dependenciesOf, dependentsOf, laneCost, lanesOf, progress, segment, since, stateTone, windowOf, type Counts, type Relation,
  } from './derive.ts';
  import { flip } from '../../lib/motion/flip.ts';
  import type { Mission, Task } from './model.ts';
  import StateIcon from '../../lib/ui/StateIcon.svelte';
  import TaskChip from './TaskChip.svelte';

  interface Props {
    mission: Mission;
    selected: string | null;
    active: string[];
    now: number;
    onselect: (id: string) => void;
  }
  let { mission, selected, active, now, onselect }: Props = $props();

  const lanes = $derived(lanesOf(mission));
  const span = $derived(windowOf(mission, now));
  const [done, total] = $derived(progress(mission));
  const deps = $derived(selected ? dependenciesOf(mission, selected) : []);
  const dependents = $derived(selected ? dependentsOf(mission, selected) : []);

  const COUNT_LABELS: { key: keyof Counts; glyph: string; label: string; tone: string }[] = [
    { key: 'done', glyph: '✔', label: 'terminadas', tone: 'good' },
    { key: 'busy', glyph: '▶', label: 'en marcha', tone: 'busy' },
    { key: 'asking', glyph: '⚠', label: 'con permiso o pregunta', tone: 'warn' },
    { key: 'stuck', glyph: '?', label: 'detenidas', tone: 'warn' },
    { key: 'blocked', glyph: '◌', label: 'bloqueadas', tone: 'warn' },
    { key: 'queued', glyph: '○', label: 'en cola', tone: 'muted' },
    { key: 'failed', glyph: '✖', label: 'fallidas', tone: 'bad' },
    { key: 'off', glyph: '⊘', label: 'canceladas', tone: 'muted' },
  ];

  function relationOf(task: Task): Relation {
    if (task.id === selected) return 'selected';
    if (deps.includes(task.id)) return 'dependency';
    if (dependents.includes(task.id)) return 'dependent';
    return 'none';
  }

  /** Flechas entre chips: izquierda y derecha dentro del carril, arriba y abajo entre carriles. */
  function onkeydown(e: KeyboardEvent): void {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    const current = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-chip]');
    if (!keys.includes(e.key) || !current) return;
    const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-lane-chips]')].map((row) => [...row.querySelectorAll<HTMLElement>('[data-chip]')]);
    const r = rows.findIndex((row) => row.includes(current));
    const c = rows[r].indexOf(current);
    const next = (list: HTMLElement[][], row: number, col: number): HTMLElement | undefined => list[row]?.[Math.min(col, (list[row]?.length ?? 1) - 1)];
    const target =
      e.key === 'ArrowLeft' ? rows[r][c - 1]
      : e.key === 'ArrowRight' ? rows[r][c + 1]
      : e.key === 'ArrowUp' ? [...rows.keys()].filter((i) => i < r && rows[i].length > 0).map((i) => next(rows, i, c)).at(-1)
      : [...rows.keys()].filter((i) => i > r && rows[i].length > 0).map((i) => next(rows, i, c))[0];
    if (!target) return;
    e.preventDefault();
    target.focus();
  }
</script>

<section class="lanes pane" data-role="lanes" aria-label="Carriles">
  <header class="pane__title">
    <span class="pane__label">Carriles</span>
    <span class="num lanes__meta">{done}/{total} · desde {since(now, span[0])}</span>
  </header>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="lanes__body" {onkeydown}>
    {#each lanes as lane (lane.id)}
      {@const counts = countsOf(lane, mission)}
      {@const cost = laneCost(lane)}
      <div class="lane" data-role="lane" data-lane={lane.id}>
        <div class="lane__head">
          <h3 class="lane__name">{lane.title}</h3>
          <span class="lane__agent">{lane.agent}</span>
          <ul class="lane__counts" aria-label="Tareas del carril por situación">
            {#each COUNT_LABELS as c}
              {#if counts[c.key] > 0}
                <li class="count num" data-tone={c.tone} title={c.label}><StateIcon glyph={c.glyph} size={11} />{counts[c.key]}<span class="sr-only"> {c.label}</span></li>
              {/if}
            {/each}
          </ul>
          {#if cost > 0}<span class="lane__cost num">${cost.toFixed(2)}</span>{/if}
        </div>
        <div class="lane__track" aria-hidden="true">
          {#each lane.tasks as task (task.id)}
            {@const seg = segment(task, span, now)}
            {#if seg}
              <span class="seg" data-tone={stateTone(task.status.state)} data-selected={task.id === selected} data-live={active.includes(task.id)} style:left="{seg.left}%" style:width="{seg.width}%"></span>
            {/if}
          {/each}
        </div>
        <div class="lane__chips" data-lane-chips use:flip={lane.tasks.map((t) => t.id).join()}>
          {#each lane.tasks as task (task.id)}
            <TaskChip {mission} {task} relation={relationOf(task)} live={active.includes(task.id)} {onselect} />
          {:else}
            <span class="lane__none">Sin tareas en esta ronda</span>
          {/each}
        </div>
      </div>
    {/each}
  </div>
</section>

<style>
  @layer components {
    .lanes { min-height: 0; }
    .lanes__meta { color: var(--fg-muted); font-weight: 400; }
    .lanes__body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--space-3); display: grid; align-content: start; gap: var(--space-4); }
    .lane { display: grid; gap: var(--space-2); }
    .lane + .lane { padding-top: var(--space-4); border-top: 1px solid var(--line); }
    .lane__head { display: flex; align-items: baseline; gap: var(--space-2); flex-wrap: wrap; min-width: 0; }
    .lane__name { font-size: var(--fs-3); font-weight: 600; text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .lane__agent { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); }
    .lane__counts { display: flex; gap: var(--space-2); margin-left: auto; }
    .count { display: inline-flex; align-items: center; gap: 3px; font-size: var(--fs-1); color: var(--fg-muted); }
    .count[data-tone='good'] { color: var(--ok); }
    .count[data-tone='busy'] { color: var(--accent-text); }
    .count[data-tone='warn'] { color: var(--warn); }
    .count[data-tone='bad'] { color: var(--danger); }
    .lane__cost { font-size: var(--fs-1); color: var(--fg-muted); }
    .lane__track { position: relative; height: 6px; background: var(--surface-3); border-radius: var(--chip-radius); overflow: hidden; }
    .seg { position: absolute; top: 0; bottom: 0; min-width: 3px; background: var(--fg-subtle); border-radius: inherit; }
    .seg[data-tone='good'] { background: var(--ok); }
    .seg[data-tone='busy'] { background: var(--accent); }
    .seg[data-tone='warn'] { background: var(--warn); }
    .seg[data-tone='bad'] { background: var(--danger); }
    .seg[data-selected='true'] { outline: 1px solid var(--fg); outline-offset: 0; }
    .seg[data-live='true'] { animation: seg-live 1.6s ease-in-out infinite; }
    @keyframes seg-live { 50% { opacity: 0.55; } }
    .lane__chips { display: flex; flex-wrap: wrap; gap: var(--space-2); min-width: 0; }
    .lane__none { font-size: var(--fs-1); color: var(--fg-subtle); }
  }
</style>
