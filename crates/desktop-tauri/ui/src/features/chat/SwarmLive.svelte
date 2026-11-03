<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import Markdown from '../../lib/md/Markdown.svelte';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { foldLines } from '../panels/calc.ts';
  import { dialogs } from '../panels/feed.svelte.ts';
  import type { SwarmAgent } from '../panels/model.ts';
  import SwarmAgentCard from '../panels/SwarmAgent.svelte';
  import Mascot from '../shell/Mascot.svelte';
  import type { MascotPose } from '../shell/mascot.ts';
  import { agentsText } from './activity.ts';
  import { loadSwarmOpen, saveSwarmOpen } from './swarm-fold.ts';
  import { recentTools, SWARM_VISIBLE_ROWS, workingText } from './swarm-summary.ts';

  interface Props {
    /** Subagentes de la ronda que aún trabajan (al menos uno). */
    agents: SwarmAgent[];
    /** Texto del turno del orquestador (stream o último Assistant); `''` si todavía no habló. */
    text: string;
    /** El turno sigue abierto. */
    busy: boolean;
    pose: MascotPose | null;
    /** Hay una acción pendiente (dock): el bloque se muestra plegado y sin poder desplegarse; el estado guardado no se toca. */
    locked?: boolean;
  }
  let { agents, text, busy, pose, locked = false }: Props = $props();
  const uid = $props.id();
  const bodyId = `${uid}-body`;

  /**
   * Una sola tarjeta para el orquestador y su swarm: plegada es una línea (quién, cuántos y las últimas herramientas);
   * desplegada añade lo que dijo el orquestador y la lista de subagentes, con altura acotada. El estado se recuerda.
   */
  let stored = $state(loadSwarmOpen());
  const open = $derived(stored && !locked);
  const voice = $derived(activeVoice());
  const recent = $derived(recentTools(agents));
  const preview = $derived(foldLines(text, 3, 72).visible.join('\n'));
  const rows = $derived(keyedAgents(agents));

  /**
   * Asigna a cada subagente una clave única para el `{#each}`: su id, o la etiqueta si aún no lo tiene; si dos
   * coinciden, la repetida lleva su posición.
   *
   * @param list subagentes de la ronda.
   * @returns cada subagente con su clave.
   */
  function keyedAgents(list: readonly SwarmAgent[]): { key: string; agent: SwarmAgent }[] {
    const seen = new Set<string>();
    return list.map((agent, index) => {
      const base = agent.id || agent.label;
      const key = seen.has(base) ? `${base}#${index}` : base;
      seen.add(key);
      return { key, agent };
    });
  }

  function toggle(): void {
    if (locked) return;
    stored = !stored;
    saveSwarmOpen(stored);
  }
</script>

<section class="slive" data-open={open} style:--slive-rows={SWARM_VISIBLE_ROWS} aria-label="Subagentes trabajando">
  <div class="slive__bar">
    <button class="slive__toggle hv" type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} disabled={locked} title={locked ? 'Hay una acción pendiente' : open ? 'Plegar el swarm' : 'Desplegar el swarm'} onclick={toggle}>
      {#if open}<CaretDown size={12} weight="bold" aria-hidden="true" />{:else}<CaretRight size={12} weight="bold" aria-hidden="true" />{/if}
      <span class="slive__fig" aria-hidden="true"><Mascot mood={busy ? 'running' : 'ok'} {pose} size="xs" /></span>
      <span class="slive__who">{voice.assistant}</span>
      <span class="chip num" data-tone="accent" aria-hidden="true">{workingText(agents.length)}</span>
      <span class="sr-only">{agentsText(agents.length)} en swarm</span>
      {#if !open}
        <span class="slive__recent" aria-hidden="true">
          {#each recent as tool (tool.text)}<span class="slive__tool" title={tool.full}>{tool.text}</span>{/each}
        </span>
      {/if}
    </button>
    <button class="btn slive__all" type="button" onclick={() => (dialogs.swarm = true)}>Ver todos</button>
  </div>
  {#if open}
    <div class="slive__body" id={bodyId}>
      {#if text.trim() !== ''}<div class="slive__said"><Markdown source={preview} caret={busy} /></div>{/if}
      <ul class="slive__list">
        {#each rows as { key, agent } (key)}
          <li><SwarmAgentCard {agent} compact /></li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  @layer components {
    .slive { --slive-row-h: 2.5rem; flex: none; display: grid; gap: var(--space-1); margin: 0 var(--space-4) var(--space-2); padding: var(--space-1) var(--space-3); background: var(--surface-2); border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); border-radius: var(--pane-radius); }
    .slive__bar { display: flex; align-items: center; gap: var(--space-2); min-width: 0; font-size: var(--fs-1); }
    .slive__toggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-2); height: 28px; padding: 0 var(--space-1); border-radius: var(--btn-radius); color: var(--fg-muted); text-align: left; }
    .slive__fig { flex: none; display: inline-flex; }
    .slive__who { flex: none; font-weight: 700; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    /* Las herramientas recientes ceden ancho antes que nada: una línea, con elipsis. */
    .slive__recent { flex: 1; min-width: 0; display: flex; gap: var(--space-2); overflow: hidden; font-family: var(--font-mono); }
    .slive__tool { min-width: 0; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .slive__tool + .slive__tool::before { content: '·'; margin-right: var(--space-2); color: var(--fg-subtle); }
    .slive__all { flex: none; height: 24px; font-size: var(--fs-1); }
    .slive__body { display: grid; gap: var(--space-2); padding-bottom: var(--space-1); }
    .slive__said { min-width: 0; font-size: var(--fs-2); overflow-wrap: anywhere; max-height: 5.4em; overflow: hidden; }
    /* Tres filas a la vista; el resto se desplaza dentro de la lista (el chat conserva su altura). */
    .slive__list { display: grid; gap: var(--space-1); max-height: calc(var(--slive-rows) * (var(--slive-row-h) + var(--space-1))); overflow-y: auto; overscroll-behavior: contain; }
    /* Todas las filas miden lo mismo en cualquier piel, así «tres filas» es una altura fija. */
    .slive__list > li { display: grid; align-items: center; min-height: var(--slive-row-h); }
  }
</style>
