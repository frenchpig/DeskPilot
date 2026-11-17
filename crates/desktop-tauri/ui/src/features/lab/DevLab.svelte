<script lang="ts">
  /**
   * Laboratorio visual (solo desarrollo + puente simulado): cambia piel, interfaz, vista del Mundo, fases del cohete
   * Ship it, pregunta y enjambre de subagentes con botones, sin escribir en la consola.
   */
  import { onDestroy } from 'svelte';
  import { THEMES } from '../../lib/theme/registry.ts';
  import { prefs, sessions } from '../../lib/stores/index.ts';
  import type { ShipPhase } from '../chat/ship.ts';
  import { shipRuns } from '../chat/ship-runs.svelte.ts';
  import { labScenario, labSearch } from './lab-url.ts';

  const OPEN_KEY = 'devlab.open';
  const PHASES: readonly { id: ShipPhase; label: string }[] = [
    { id: 'preparing', label: 'Preparando' },
    { id: 'checking', label: 'Chequeando' },
    { id: 'deploying', label: 'Desplegando' },
    { id: 'success', label: 'Éxito' },
    { id: 'failure', label: 'Fallo' },
    { id: 'unconfirmed', label: 'Sin confirmar' },
  ];
  /** Duración de cada fase previa al desenlace en la secuencia automática (ms). */
  const STEP_MS = 2200;
  const SWARMS = [0, 3, 8, 16] as const;

  let open = $state(localStorage.getItem(OPEN_KEY) !== '0');
  let phase = $state<ShipPhase | null>(null);
  let timers: ReturnType<typeof setTimeout>[] = [];
  const scenario = labScenario(location.search);

  $effect(() => {
    localStorage.setItem(OPEN_KEY, open ? '1' : '0');
  });

  onDestroy(stopSequence);

  /** Cancela la secuencia automática en curso. */
  function stopSequence(): void {
    for (const t of timers) clearTimeout(t);
    timers = [];
  }

  /**
   * Pone el cohete de la sesión activa en una fase (o lo apaga con `null`).
   * @param next fase del Ship it.
   */
  function ship(next: ShipPhase | null): void {
    const id = sessions.activeId;
    phase = next;
    if (!id) return;
    if (next === null) shipRuns.clear(id);
    else shipRuns.set(id, { id: `lab-${next}`, after: 0, phase: next, detail: '', started: true });
  }

  /**
   * Recorre preparar → chequear → desplegar → desenlace.
   * @param end fase final.
   */
  function sequence(end: 'success' | 'failure'): void {
    stopSequence();
    const steps: ShipPhase[] = ['preparing', 'checking', 'deploying', end];
    steps.forEach((step, i) => timers.push(setTimeout(() => ship(step), i * STEP_MS)));
  }

  /**
   * Recarga con otra pregunta/enjambre simulados conservando piel, interfaz y vista.
   * @param change parte del escenario que cambia.
   */
  function reload(change: Partial<{ question: boolean; swarm: number }>): void {
    const next = { ...scenario, ...change };
    location.search = labSearch(location.search, { skin: prefs.skin, interfaceMode: prefs.interfaceMode, layout: prefs.worldLayout, ...next });
  }

  /**
   * Avanza a la piel anterior o siguiente.
   * @param step -1 o 1.
   */
  function cycleSkin(step: number): void {
    const at = THEMES.findIndex((t) => t.id === prefs.skin);
    prefs.setSkin(THEMES[(at + step + THEMES.length) % THEMES.length].id);
  }
</script>

<aside class="lab" data-open={open} aria-label="Laboratorio visual">
  <button type="button" class="lab__head" aria-expanded={open} onclick={() => (open = !open)}>
    <span class="lab__dot"></span>Laboratorio <span class="lab__skin">{THEMES.find((t) => t.id === prefs.skin)?.name ?? prefs.skin}</span>
  </button>
  {#if open}
    <div class="lab__body">
      <section>
        <h3>Piel <span class="lab__nav"><button type="button" onclick={() => cycleSkin(-1)} aria-label="Piel anterior">◀</button><button type="button" onclick={() => cycleSkin(1)} aria-label="Piel siguiente">▶</button></span></h3>
        <div class="lab__grid">
          {#each THEMES as theme (theme.id)}
            <button type="button" aria-pressed={prefs.skin === theme.id} onclick={() => prefs.setSkin(theme.id)}>{theme.name}</button>
          {/each}
        </div>
      </section>
      <section>
        <h3>Interfaz</h3>
        <div class="lab__row">
          <button type="button" aria-pressed={prefs.interfaceMode === 'classic'} onclick={() => prefs.setInterfaceMode('classic')}>Clásica</button>
          <button type="button" aria-pressed={prefs.interfaceMode === 'world'} onclick={() => prefs.setInterfaceMode('world')}>Mundo</button>
          <button type="button" aria-pressed={prefs.worldLayout === 'full'} onclick={() => prefs.setWorldLayout('full')}>Chat completo</button>
          <button type="button" aria-pressed={prefs.worldLayout === 'freecam'} onclick={() => prefs.setWorldLayout('freecam')}>Freecam</button>
        </div>
      </section>
      <section>
        <h3>Cohete Ship it</h3>
        <div class="lab__row">
          {#each PHASES as p (p.id)}
            <button type="button" aria-pressed={phase === p.id} onclick={() => { stopSequence(); ship(p.id); }}>{p.label}</button>
          {/each}
          <button type="button" aria-pressed={phase === null} onclick={() => { stopSequence(); ship(null); }}>Apagar</button>
        </div>
        <div class="lab__row">
          <button type="button" class="lab__go" onclick={() => sequence('success')}>▶ Lanzamiento completo</button>
          <button type="button" class="lab__go lab__go--bad" onclick={() => sequence('failure')}>▶ Lanzamiento fallido</button>
        </div>
      </section>
      <section>
        <h3>Chat (recarga)</h3>
        <div class="lab__row">
          <button type="button" aria-pressed={scenario.question} onclick={() => reload({ question: !scenario.question })}>Pregunta {scenario.question ? 'on' : 'off'}</button>
          {#each SWARMS as n (n)}
            <button type="button" aria-pressed={scenario.swarm === n} onclick={() => reload({ swarm: n })}>{n === 0 ? 'Sin subagentes' : `${n} subagentes`}</button>
          {/each}
        </div>
      </section>
    </div>
  {/if}
</aside>

<style>
  .lab {
    position: fixed; left: 12px; bottom: 12px; z-index: 2147483000; width: 340px; max-height: calc(100vh - 24px); overflow: auto;
    color: #e8ecf5; background: rgb(14 17 26 / 0.94); border: 1px solid #3a4258; border-radius: 10px;
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.45); font: 12px/1.35 system-ui, sans-serif;
  }
  .lab[data-open='false'] { width: auto; }
  .lab__head {
    display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; color: inherit; background: none; border: 0;
    font: 600 12px/1 system-ui, sans-serif; cursor: pointer; text-align: left;
  }
  .lab__dot { width: 8px; height: 8px; border-radius: 50%; background: #ff9f43; box-shadow: 0 0 8px #ff9f43; }
  .lab__skin { margin-left: auto; color: #9aa6c0; font-weight: 400; }
  .lab__body { display: grid; gap: 10px; padding: 0 12px 12px; }
  h3 { display: flex; align-items: center; margin: 0 0 6px; color: #9aa6c0; font: 600 10px/1 system-ui, sans-serif; letter-spacing: 0.08em; text-transform: uppercase; }
  .lab__nav { display: flex; gap: 4px; margin-left: auto; }
  .lab__grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; }
  .lab__row { display: flex; flex-wrap: wrap; gap: 4px; }
  .lab__row + .lab__row { margin-top: 6px; }
  button:not(.lab__head) {
    padding: 5px 8px; color: #dfe5f2; background: #20263a; border: 1px solid #343d57; border-radius: 6px;
    font: 12px/1.2 system-ui, sans-serif; cursor: pointer; text-align: left;
  }
  button:not(.lab__head):hover { background: #2a3350; }
  button[aria-pressed='true'] { color: #111; background: #ffb347; border-color: #ffb347; }
  .lab__go { flex: 1; color: #d7ffe6 !important; background: #1b3a2a !important; border-color: #2f6b4b !important; }
  .lab__go--bad { color: #ffdcdc !important; background: #3d1d22 !important; border-color: #7a3540 !important; }
  button:focus-visible { outline: 2px solid #ffb347; outline-offset: 1px; }
</style>
