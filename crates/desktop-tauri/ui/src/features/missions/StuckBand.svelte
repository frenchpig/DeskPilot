<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import Play from 'phosphor-svelte/lib/Play';
  import Terminal from 'phosphor-svelte/lib/Terminal';
  import Warning from 'phosphor-svelte/lib/Warning';
  import Wrench from 'phosphor-svelte/lib/Wrench';
  import Band from './Band.svelte';
  import type { MissionsController } from './controller.svelte.ts';
  import { blockedTasks, describeBlocker, stuckTasks, taskCause, taskLabel, taskStateLabel, waitingOn } from './derive.ts';

  interface Props { ctl: MissionsController; onactions: (taskId: string) => void }
  let { ctl, onactions }: Props = $props();

  const mission = $derived(ctl.detail);
  const stuck = $derived(mission ? stuckTasks(mission) : []);
  const task = $derived(stuck[0] ?? null);
  const waiting = $derived(mission && task ? waitingOn(mission, task.id) : 0);
  /** Tareas bloqueadas por la carpeta compartida (el servicio informa el bloqueo; no se deduce de las dependencias). */
  const byFolder = $derived(mission ? blockedTasks(mission).filter((b) => b.blocker.kind === 'folder') : []);
  const retry = $derived(task ? ctl.canTask(task, 'retry') : null);
  const open = $derived(task ? ctl.canTask(task, 'open') : null);
</script>

{#if mission && task}
  <Band label="Tarea detenida">
    {#snippet icon()}<Warning size={16} weight="fill" aria-hidden="true" />{/snippet}
    <strong>«{taskLabel(task, 40)}» {taskStateLabel(mission, task)}</strong>
    <span class="band__detail">Por qué se detuvo: {taskCause(task)}</span>
    <span class="band__detail">
      {#if waiting > 0}{waiting} {waiting === 1 ? 'tarea espera' : 'tareas esperan'} a que se resuelva.{/if}
      {#if stuck.length > 1}+{stuck.length - 1} {stuck.length === 2 ? 'detenida más' : 'detenidas más'}.{/if}
    </span>
    {#each byFolder.slice(0, 3) as b (b.task.id)}
      <span class="band__detail">«{taskLabel(b.task, 30)}» {describeBlocker(mission, b.blocker)}.</span>
    {/each}
    {#if byFolder.length > 3}<span class="band__detail">+{byFolder.length - 3} más por la carpeta compartida.</span>{/if}
    {#snippet actions()}
      <button class="btn btn--primary" type="button" onclick={() => onactions(task.id)}><Wrench size={14} aria-hidden="true" />Acciones</button>
      {#if retry?.allowed}<button class="btn" type="button" disabled={ctl.busy} onclick={() => void ctl.retry(task)}><ArrowClockwise size={14} aria-hidden="true" />Reintentar</button>{/if}
      {#if open?.allowed}<button class="btn" type="button" disabled={ctl.busy} onclick={() => void ctl.openSession(task)}><Terminal size={14} aria-hidden="true" />Abrir sesión</button>{/if}
      {#if mission.paused}<button class="btn" type="button" disabled={ctl.busy} onclick={() => void ctl.resume()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar misión</button>{/if}
    {/snippet}
  </Band>
{/if}
