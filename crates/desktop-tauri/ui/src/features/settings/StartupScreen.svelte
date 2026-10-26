<script lang="ts">
  import { onMount } from 'svelte';
  import ArrowsClockwise from 'phosphor-svelte/lib/ArrowsClockwise';
  import Check from 'phosphor-svelte/lib/Check';
  import CircleNotch from 'phosphor-svelte/lib/CircleNotch';
  import Warning from 'phosphor-svelte/lib/Warning';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { rt } from '../../lib/stores/index.ts';
  import { appliedCount, hasNews, otherNotes, pendingChanges, runStartupCheck, type StartupStep, type StartupView } from './startup.ts';

  /** Fases: planificando, plan listo, esperando la confirmación, aplicando, terminado o con error. */
  type Phase = 'planning' | 'plan' | 'confirming' | 'applying' | 'done' | 'error';

  const STATE_TEXT: Record<StartupStep['state'], string> = { pending: 'pendiente', checking: 'verificando…', ok: 'al día', issues: 'requiere atención' };

  let phase = $state<Phase>('planning');
  let view = $state.raw<StartupView | null>(null);
  let failure = $state<string | null>(null);
  let controller: AbortController | null = null;

  const pending = $derived(view ? pendingChanges(view) : []);
  const notes = $derived(view ? otherNotes(view) : []);
  const applied = $derived(view ? appliedCount(view) : 0);
  const foreign = $derived(view ? view.steps.flatMap((s) => s.foreign.map((f) => ({ part: s.name, text: f }))) : []);
  const errors = $derived(view ? view.steps.flatMap((s) => s.errors.map((e) => ({ part: s.name, text: e }))) : []);
  const working = $derived(phase === 'planning' || phase === 'applying');

  /**
   * Verifica la instalación. Solo se aplican cambios tras la confirmación explícita del usuario;
   * sin ella, la verificación únicamente planifica (`dry_run`).
   *
   * @param apply aplicar los cambios pendientes.
   */
  async function run(apply: boolean): Promise<void> {
    controller?.abort();
    const mine = new AbortController();
    controller = mine;
    phase = apply ? 'applying' : 'planning';
    failure = null;
    try {
      const final = await runStartupCheck(rt().ipc, { apply, signal: mine.signal, onProgress: (v) => { if (controller === mine) view = v; } });
      if (controller !== mine) return;
      view = final;
      phase = final.failed ? 'error' : apply ? 'done' : 'plan';
      if (final.failed) failure = final.failed;
    } catch (e) {
      if (controller !== mine) return;
      failure = toIpcError(e).message;
      phase = 'error';
    }
  }

  onMount(() => {
    void run(false);
    return () => controller?.abort();
  });
</script>

<section class="startup" aria-labelledby="startup-title" aria-busy={working}>
  <header class="startup__head">
    <div>
      <h3 id="startup-title" class="startup__title">Instalación compartida</h3>
      <p class="startup__lead">Skills, reglas, agentes, hooks y el MCP de Agent Team que comparten Claude, Codex y Cursor.</p>
    </div>
    <button class="btn" type="button" disabled={working} onclick={() => void run(false)}><ArrowsClockwise size={14} aria-hidden="true" />Volver a verificar</button>
  </header>

  <ol class="steps" aria-label="Partes de la instalación">
    {#if view}
      {#each view.steps as step (step.name)}
        <li class="step" data-state={step.state}>
          <span class="step__icon" aria-hidden="true">
            {#if step.state === 'checking'}<CircleNotch size={16} class="step__spin" />
            {:else if step.state === 'ok'}<Check size={16} weight="bold" />
            {:else if step.state === 'issues'}<Warning size={16} weight="bold" />
            {:else}<span class="step__dot"></span>{/if}
          </span>
          <span class="step__name">{step.name}</span>
          <span class="step__state">{STATE_TEXT[step.state]}{#if step.applied > 0} · {step.applied} cambios aplicados{/if}</span>
        </li>
      {/each}
    {:else}
      <li class="step" data-state="checking"><span class="step__name">Conectando con el servicio…</span></li>
    {/if}
  </ol>

  <div class="live" aria-live="polite">
    {#if phase === 'planning'}
      <p class="note">Planificando sin escribir nada: esta comprobación no cambia tus archivos.</p>
    {:else if phase === 'applying'}
      <p class="note">Aplicando los cambios…</p>
    {:else if phase === 'plan' && view && !hasNews(view)}
      <p class="note note--ok">Todo está al día. No hay nada que aplicar.</p>
    {:else if phase === 'done'}
      <p class="note note--ok">{applied > 0 ? `Listo: ${applied} cambios aplicados.` : 'Listo: no hubo cambios que aplicar.'}</p>
    {/if}
  </div>

  {#if pending.length > 0 && phase !== 'applying'}
    <section class="block" aria-labelledby="pending-title">
      <h4 id="pending-title" class="block__title">Cambios pendientes ({pending.length})</h4>
      <ul class="list">{#each pending as change}<li>{change}</li>{/each}</ul>
      {#if phase === 'plan'}
        <button class="btn btn--primary" type="button" aria-describedby="startup-warning" onclick={() => (phase = 'confirming')}>Aplicar los cambios…</button>
      {/if}
    </section>
  {/if}

  {#if phase === 'confirming'}
    <div class="confirm" role="alertdialog" aria-labelledby="confirm-title" aria-describedby="startup-warning">
      <h4 id="confirm-title" class="confirm__title">¿Aplicar {pending.length} cambios?</h4>
      <p id="startup-warning" class="confirm__text">Escribe en <code>~/.claude</code>, <code>~/.codex</code> y <code>~/.cursor</code>. Antes se guarda una copia de lo que se reemplaza. Lo ajeno no se toca.</p>
      <div class="confirm__row">
        <button class="btn" type="button" onclick={() => (phase = 'plan')}>Cancelar</button>
        <button class="btn btn--danger" type="button" onclick={() => void run(true)}>Sí, aplicar los cambios</button>
      </div>
    </div>
  {/if}

  {#if foreign.length > 0}
    <section class="block" aria-labelledby="foreign-title">
      <h4 id="foreign-title" class="block__title">Ajeno, sin tocar</h4>
      <ul class="list">{#each foreign as f}<li><span class="tag">{f.part}</span>{f.text}</li>{/each}</ul>
      <p class="hint">Se aplica a mano con <code>agent-team-claude sync --force</code>.</p>
    </section>
  {/if}

  {#if errors.length > 0}
    <section class="block block--error" aria-labelledby="errors-title">
      <h4 id="errors-title" class="block__title">Fallos</h4>
      <ul class="list">{#each errors as f}<li><span class="tag">{f.part}</span>{f.text}</li>{/each}</ul>
    </section>
  {/if}

  {#if notes.length > 0}
    <ul class="list list--notes" aria-label="Avisos">{#each notes as n}<li>{n}</li>{/each}</ul>
  {/if}

  {#if failure}
    <p class="note note--error" role="alert">{failure}</p>
  {/if}
</section>

<style>
  @layer components {
    .startup { display: grid; gap: var(--space-4); align-content: start; max-width: 760px; }
    .startup__head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-4); }
    .startup__title { font-size: var(--fs-4); }
    .startup__lead { margin-top: 2px; font-size: var(--fs-2); color: var(--fg-muted); max-width: 56ch; }
    .steps { display: grid; border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); }
    .step { display: grid; grid-template-columns: 20px 140px minmax(0, 1fr); align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); font-size: var(--fs-2); }
    .step + .step { border-top: 1px solid var(--line); }
    .step__name { font-weight: 600; }
    .step__state { color: var(--fg-muted); }
    .step[data-state='ok'] .step__icon { color: var(--ok); }
    .step[data-state='issues'] .step__icon, .step[data-state='issues'] .step__state { color: var(--warn); }
    .step[data-state='checking'] .step__icon { color: var(--accent-text); }
    .step__icon { display: inline-grid; place-items: center; }
    .step__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--fg-subtle); }
    :global(.step__spin) { animation: startup-spin 1s linear infinite; }
    @keyframes startup-spin { to { transform: rotate(360deg); } }
    .note { font-size: var(--fs-2); color: var(--fg-muted); }
    .note--ok { color: var(--ok); }
    .note--error { color: var(--danger); }
    .block { display: grid; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); }
    .block--error { border-color: var(--danger); }
    .block__title { font-size: var(--fs-2); color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .list { display: grid; gap: var(--space-1); font-size: var(--fs-2); }
    .list--notes { color: var(--fg-muted); }
    .tag { margin-right: var(--space-2); padding: 0 var(--space-1); font-size: var(--fs-1); color: var(--fg-muted); border: 1px solid var(--line); border-radius: var(--chip-radius); }
    .hint { font-size: var(--fs-1); color: var(--fg-muted); }
    .block .btn { width: fit-content; margin-top: var(--space-1); }
    .confirm { display: grid; gap: var(--space-2); padding: var(--space-4); border: 1px solid var(--warn); border-radius: var(--pane-radius); background: var(--surface-2); }
    .confirm__title { font-size: var(--fs-3); }
    .confirm__text { font-size: var(--fs-2); color: var(--fg-muted); }
    .confirm__row { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-2); }
    code { padding: 0 4px; font-size: var(--fs-1); background: var(--surface-3); border-radius: var(--chip-radius); }
  }
</style>
