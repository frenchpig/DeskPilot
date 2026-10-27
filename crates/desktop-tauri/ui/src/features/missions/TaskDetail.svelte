<script lang="ts">
  import Paperclip from 'phosphor-svelte/lib/Paperclip';
  import Markdown from '../../lib/md/Markdown.svelte';
  import { formatTokens } from '../../lib/format.ts';
  import type { MissionsController } from './controller.svelte.ts';
  import {
    agentMessages, blockedBy, clip, describeBlocker, dependenciesOf, dependentsOf, laneName, longElapsed, needsReconcile, since, stateClass, stateTone, taskCause, taskGlyph,
    taskHint, taskLabel, taskOutput, taskStateLabel, waitingOn,
  } from './derive.ts';
  import type { LiveTool, Mission, Task } from './model.ts';
  import { STAGE_LABEL } from './model.ts';
  import StateIcon from '../../lib/ui/StateIcon.svelte';
  import TaskActions from './TaskActions.svelte';

  interface Props {
    ctl: MissionsController;
    mission: Mission;
    task: Task;
    live: LiveTool[];
    running: boolean;
    now: number;
    onselect: (id: string) => void;
    onartifact: (id: string, name: string) => void;
  }
  let { ctl, mission, task, live, running, now, onselect, onartifact }: Props = $props();

  const MESSAGES = 4;
  const RESULT_CHARS = 600;
  const stopped = $derived(needsReconcile(task) || (stateClass(task.status.state) === 'failed' && !task.resolution));
  const blocker = $derived(blockedBy(mission, task));
  const deps = $derived(dependenciesOf(mission, task.id).flatMap((id) => mission.tasks.find((t) => t.id === id) ?? []));
  const waiters = $derived(dependentsOf(mission, task.id).flatMap((id) => mission.tasks.find((t) => t.id === id) ?? []));
  const messages = $derived(agentMessages(task).slice(-MESSAGES));
  const output = $derived(taskOutput(task));
  const waitingCount = $derived(waitingOn(mission, task.id));
  const tokens = $derived(task.input_tokens !== null && task.output_tokens !== null ? `${formatTokens(task.input_tokens)} entrada / ${formatTokens(task.output_tokens)} salida` : '');
  const numbers = $derived(
    [
      task.started_at !== null ? `empezó ${since(now, task.started_at)}` : 'sin empezar',
      task.started_at !== null && task.finished_at === null ? `lleva ${longElapsed((now - task.started_at) * 1000)}` : '',
      task.duration_ms > 0 ? `${longElapsed(task.duration_ms)} en ${task.turns} turnos` : '',
      tokens,
      `$${(task.cost_usd ?? 0).toFixed(2)}`,
    ].filter(Boolean),
  );
</script>

<div class="td">
  <header class="td__head">
    <h3 class="td__title" data-tone={stateTone(task.status.state)}>
      <StateIcon glyph={taskGlyph(mission, task)} size={14} />
      <span>{taskLabel(task, 60)}</span>
    </h3>
    <p class="td__state">{taskStateLabel(mission, task)} · {laneName(mission, task.id)} · {STAGE_LABEL[task.stage]}</p>
  </header>

  {#if stopped}
    <section class="td__why" aria-label="Por qué está parada">
      <h4>Por qué está parada</h4>
      <p>{taskCause(task)}{#if task.blocked_at ?? task.finished_at} · desde {since(now, (task.blocked_at ?? task.finished_at) as number)}{/if}</p>
      {#if waitingCount > 0}<p>{waitingCount} {waitingCount === 1 ? 'tarea espera' : 'tareas esperan'} a que se resuelva.</p>{/if}
      <p class="td__hint">{taskHint(task)}</p>
    </section>
  {/if}
  {#if blocker}
    <p class="td__note" data-tone="warn" data-blocker={blocker.kind}>Bloqueada: {describeBlocker(mission, blocker)}. Resuélvela primero.</p>
  {/if}
  {#if task.resolution}
    <p class="td__note" data-tone="warn">Cerrada a mano · {clip(task.resolution.summary, 200)}</p>
  {/if}

  {#if running}
    <section class="td__live" aria-label="En marcha">
      <p>En marcha: las acciones se habilitan cuando termine.</p>
      {#each live.slice(-3).reverse() as tool}<p class="td__tool">Ahora · {tool.label}</p>{/each}
    </section>
  {:else}
    <TaskActions {ctl} {task} />
  {/if}

  <section class="td__rel" aria-label="Dependencias">
    <div><span class="td__k">Depende de</span>
      {#if deps.length === 0}<span class="td__none">nada</span>{/if}
      {#each deps as d (d.id)}<button class="td__link" type="button" onclick={() => onselect(d.id)}><StateIcon glyph={taskGlyph(mission, d)} size={11} />{taskLabel(d, 24)}</button>{/each}
    </div>
    <div><span class="td__k">La esperan</span>
      {#if waiters.length === 0}<span class="td__none">nadie</span>{/if}
      {#each waiters as d (d.id)}<button class="td__link" type="button" onclick={() => onselect(d.id)}><StateIcon glyph={taskGlyph(mission, d)} size={11} />{taskLabel(d, 24)}</button>{/each}
    </div>
  </section>
  <p class="td__numbers num">{numbers.join(' · ')}</p>

  <section class="td__section" aria-label="Encargo"><h4>Encargo</h4><Markdown source={task.instruction} /></section>

  {#if messages.length > 0}
    <section class="td__section" aria-label="Últimos mensajes">
      <h4>Últimos mensajes</h4>
      {#each messages as text}<p class="td__msg">{text}</p>{/each}
    </section>
  {/if}

  <section class="td__section" aria-label="Resultado">
    <h4>Resultado</h4>
    {#if output.trim() === ''}
      <p class="td__none">(vacío){task.error === null && !task.block ? ' · sin error registrado' : ''}</p>
    {:else}
      <p class="td__result">{clip(output, RESULT_CHARS)}</p>
    {/if}
    {#if task.artifacts.length > 0}
      <ul class="td__arts" aria-label="Artefactos">
        {#each task.artifacts as a (a.id)}
          <li><button class="td__link" type="button" onclick={() => onartifact(a.id, a.name)}><Paperclip size={11} aria-hidden="true" />{a.name}</button></li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  @layer components {
    .td { display: grid; gap: var(--space-4); align-content: start; }
    .td__head { display: grid; gap: 2px; }
    .td__title { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-4); line-height: var(--lh-tight); }
    .td__title[data-tone='good'] { color: var(--ok); }
    .td__title[data-tone='busy'] { color: var(--accent-text); }
    .td__title[data-tone='warn'] { color: var(--warn); }
    .td__title[data-tone='bad'] { color: var(--danger); }
    .td__title span { color: var(--fg); overflow-wrap: anywhere; }
    .td__state { font-size: var(--fs-1); color: var(--fg-muted); }
    .td h4 { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .td__why { display: grid; gap: var(--space-1); padding: var(--space-3); font-size: var(--fs-2); background: color-mix(in srgb, var(--warn) 9%, var(--surface-2)); border: 1px solid color-mix(in srgb, var(--warn) 38%, var(--line)); border-radius: var(--pane-radius); }
    .td__why h4 { color: var(--warn); }
    .td__hint { color: var(--accent-text); }
    .td__note { font-size: var(--fs-2); color: var(--warn); }
    .td__live { display: grid; gap: 2px; font-size: var(--fs-2); color: var(--accent-text); }
    .td__tool { font-family: var(--font-mono); font-size: var(--fs-1); color: var(--fg-muted); }
    .td__rel { display: grid; gap: var(--space-2); font-size: var(--fs-2); }
    .td__rel > div { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    .td__k { color: var(--fg-muted); font-size: var(--fs-1); min-width: 5.5em; }
    .td__none { color: var(--fg-subtle); font-size: var(--fs-2); }
    .td__link { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 var(--space-2); font-size: var(--fs-1); color: var(--fg); background: var(--chip-bg); border: var(--chip-border, 1px solid var(--line)); border-radius: var(--chip-radius); }
    .td__link:hover { border-color: var(--accent); }
    .td__numbers { font-size: var(--fs-1); color: var(--fg-muted); }
    .td__section { display: grid; gap: var(--space-2); }
    .td__msg { padding-left: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .td__result { font-size: var(--fs-2); white-space: pre-wrap; overflow-wrap: anywhere; }
    .td__arts { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  }
</style>
