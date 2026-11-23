<script lang="ts">
  import { blockedBy, describeBlocker, stateTone, taskGlyph, taskLabel, taskStateLabel, type Relation } from './derive.ts';
  import type { Mission, Task } from './model.ts';
  import StateIcon from '../../lib/ui/StateIcon.svelte';

  interface Props {
    mission: Mission;
    task: Task;
    relation: Relation;
    live: boolean;
    onselect: (id: string) => void;
  }
  let { mission, task, relation, live, onselect }: Props = $props();

  const glyph = $derived(taskGlyph(mission, task));
  const tone = $derived(stateTone(task.status.state));
  const state = $derived(taskStateLabel(mission, task));
  /** Qué la bloquea (dependencia detenida o carpeta compartida sin conciliar), si algo. */
  const blocker = $derived(blockedBy(mission, task));
  const blockerText = $derived(blocker ? `Bloqueada: ${describeBlocker(mission, blocker)}` : '');
  const relationText = $derived(relation === 'dependency' ? 'Dependencia de la tarea elegida' : relation === 'dependent' ? 'Espera a la tarea elegida' : '');
</script>

<button
  class="chip-task hv"
  data-role="taskchip"
  type="button"
  data-chip={task.id}
  data-flip={task.id}
  data-tone={tone}
  data-relation={relation}
  data-live={live}
  data-blocker={blocker?.kind}
  title={blockerText || undefined}
  aria-pressed={relation === 'selected'}
  onclick={() => onselect(task.id)}
>
  <span class="chip-task__icon"><StateIcon {glyph} size={12} /></span>
  <span class="chip-task__label">{taskLabel(task, 28)}</span>
  <span class="sr-only">: {state}{blockerText ? `. ${blockerText}` : ''}{relationText ? `. ${relationText}` : ''}</span>
</button>

<style>
  @layer components {
    .chip-task {
      display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; height: 26px; padding: 0 var(--space-2);
      font-size: var(--fs-1); color: var(--fg); background: var(--chip-bg); border: var(--chip-border, 1px solid var(--line)); border-radius: var(--chip-radius);
      text-align: left; cursor: pointer;
    }
    .chip-task__icon { display: inline-grid; place-items: center; flex: none; color: var(--fg-muted); }
    .chip-task__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip-task[data-tone='good'] .chip-task__icon { color: var(--ok); }
    .chip-task[data-tone='busy'] .chip-task__icon { color: var(--accent-text); }
    .chip-task[data-tone='warn'] .chip-task__icon { color: var(--warn); }
    .chip-task[data-tone='bad'] .chip-task__icon { color: var(--danger); }
    .chip-task[data-tone='muted'] { color: var(--fg-muted); }
    .chip-task[data-tone='warn'] { border-color: color-mix(in srgb, var(--warn) 55%, var(--line)); }
    .chip-task[data-tone='bad'] { border-color: color-mix(in srgb, var(--danger) 55%, var(--line)); }
    .chip-task[data-blocker='folder'] { border-style: dotted; border-color: var(--warn); }
    .chip-task[data-relation='selected'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); border-color: var(--accent); }
    .chip-task[data-relation='dependency'] { border-style: dashed; border-color: var(--info); }
    .chip-task[data-relation='dependent'] { border-style: dashed; border-color: var(--accent); }
    .chip-task[data-live='true'] .chip-task__icon { animation: chip-live 1.6s ease-in-out infinite; }
    @keyframes chip-live { 50% { opacity: 0.35; } }
  }
</style>
