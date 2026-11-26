<script lang="ts">
  import TerminalWindow from 'phosphor-svelte/lib/TerminalWindow';
  import Tray from 'phosphor-svelte/lib/Tray';
  import { untrack } from 'svelte';
  import MacroBar from '../macros/MacroBar.svelte';
  import type { SwarmAgent } from '../panels/model.ts';
  import type { MascotPose } from '../shell/mascot.ts';
  import ActivityPill from './ActivityPill.svelte';
  import type { Activity } from './activity.ts';
  import { extras } from './extras.svelte.ts';
  import OrchestratorDock from './OrchestratorDock.svelte';
  import QueueStrip from './QueueStrip.svelte';
  import SwarmLive from './SwarmLive.svelte';
  import TerminalDock from './TerminalDock.svelte';
  import { terminal } from './terminal.svelte.ts';
  import { toggledPanel, visiblePanel, type TrayPanel } from './tray.ts';
  import { chatView } from './view.svelte.ts';

  interface Props {
    session: string;
    /** Carpeta del proyecto: donde corre la terminal. */
    cwd: string;
    /** El turno sigue abierto. */
    busy: boolean;
    /** Hay una acción pendiente (permiso, plan o pregunta): los chips se deshabilitan y el swarm queda plegado a la vista. */
    locked: boolean;
    /** Subagentes de la ronda que aún trabajan. */
    agents: SwarmAgent[];
    /** Subagentes fallidos que la persona aún no quitó. */
    failed: SwarmAgent[];
    /** Texto del turno del orquestador. */
    text: string;
    /** Pose de la actividad en curso; sin ella, la del swarm o la del orquestador. */
    pose: MascotPose | null;
    /** Lo que hace el agente ahora. */
    activity: Activity | null;
  }
  let { session, cwd, busy, locked, agents, failed, text, pose, activity }: Props = $props();

  /**
   * Bandeja del chat: una fila con los chips Swarm, Cola, Terminal y Actividad. Solo un panel está abierto a la vez
   * (el tablero del swarm, la cola o la terminal) y todos tienen alto máximo con scroll interno para que la
   * conversación conserve su espacio. Con una acción pendiente los chips se deshabilitan; la terminal que abre
   * «Ejecutar yo» sí se ve.
   */
  const queue = $derived(extras.of(session).queue);
  const hasQueue = $derived(queue.items.length > 0 || queue.paused);
  const hasSwarm = $derived(agents.length > 0 || failed.length > 0);
  const panel = $derived(visiblePanel({ choice: chatView.tray, terminal: terminal.open, locked, hasSwarm, hasQueue }));

  /** Sin cola no hay panel que recordar: el chip vuelve a empezar cerrado la próxima vez. */
  $effect(() => {
    if (!hasQueue && untrack(() => chatView.tray) === 'queue') chatView.setTray(null);
  });

  /** Abrir la terminal por otra vía (permiso, paleta, barra del agente) cierra el panel que hubiera. */
  $effect(() => {
    if (terminal.open && untrack(() => chatView.tray) !== null) chatView.setTray(null);
  });

  /**
   * Abre el panel de un chip (o lo cierra si ya estaba abierto), cerrando cualquier otro.
   *
   * @param chip chip pulsado.
   */
  function choose(chip: TrayPanel): void {
    if (locked) return;
    const next = toggledPanel(panel, chip);
    terminal.open = next === 'terminal';
    if (!terminal.open) terminal.focused = false;
    chatView.setTray(next === 'terminal' ? null : next);
  }
</script>

<section class="tray" data-role="docks" aria-label="Bandeja del chat" data-locked={locked} data-panel={panel ?? 'none'}>
  <div class="tray__bar">
    {#if hasSwarm}
      <SwarmLive {agents} {failed} {text} {busy} pose={pose ?? 'spawn'} {locked} unfolded={panel === 'swarm'} onfold={() => choose('swarm')} />
    {:else if busy}
      <OrchestratorDock {text} {busy} pose={pose ?? 'think'} compact />
    {/if}
    {#if hasQueue}
      <button class="btn tray__chip" type="button" aria-pressed={panel === 'queue'} aria-controls={panel === 'queue' ? 'tray-queue' : undefined} disabled={locked} title={locked ? 'Hay una acción pendiente' : 'Mensajes en cola'} onclick={() => choose('queue')}>
        <Tray size={14} aria-hidden="true" />Cola <span class="num">({queue.items.length})</span>
      </button>
    {/if}
    <button class="btn tray__chip" type="button" aria-label={panel === 'terminal' ? 'Cerrar la terminal' : 'Abrir la terminal'} aria-pressed={panel === 'terminal'} aria-controls={panel === 'terminal' ? 'tray-terminal' : undefined} disabled={locked} title={locked ? 'Hay una acción pendiente' : 'Terminal: corre comandos con tus permisos, no con los del agente'} onclick={() => choose('terminal')}>
      <TerminalWindow size={14} aria-hidden="true" />Terminal
    </button>
    <MacroBar />
    <ActivityPill {activity} />
  </div>
  {#if panel === 'queue'}
    <div class="tray__panel" id="tray-queue"><QueueStrip {session} /></div>
  {:else if panel === 'terminal'}
    <div class="tray__panel" id="tray-terminal"><TerminalDock {session} {cwd} /></div>
  {/if}
</section>

<style>
  @layer components {
    .tray { flex: none; display: grid; gap: var(--space-2); padding: var(--space-1) var(--space-4); }
    /* Chips en una fila; si no caben (o el tablero del swarm se despliega a todo el ancho) pasan a la siguiente. */
    .tray__bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); min-width: 0; }
    .tray__chip { flex: none; display: inline-flex; align-items: center; gap: var(--space-1); min-height: 0; height: 26px; padding-inline: var(--space-3); font-size: var(--fs-1); }
    /* Con una acción pendiente la bandeja cede alto a la tarjeta. */
    .tray[data-locked='true'] { padding-block: 0; }
    .tray[data-locked='true'] :global(:is(.orch, .slive__bar)) { padding-block: 0; }
    .tray__chip[aria-pressed='true'] { border-color: var(--accent); color: var(--accent-text); }
    .tray__chip:disabled { opacity: 0.55; }
    /* El panel abierto tiene alto máximo y hace scroll interno: la conversación cede lo mínimo. */
    .tray__panel { max-height: min(36vh, 300px); overflow-y: auto; overscroll-behavior: contain; animation: tray-in 0.16s ease-out; }
    @keyframes tray-in { from { opacity: 0; transform: translateY(6px); } }
    @media (prefers-reduced-motion: reduce) {
      .tray__panel { animation: none; }
    }
  }
</style>
