<script lang="ts">
  import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import { onMount, untrack } from 'svelte';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import type { AgentCfg } from '../../lib/ipc/gen/AgentCfg.ts';
  import type { PreviousSession } from '../../lib/ipc/types.ts';
  import { rt } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { AgentKind } from '../../lib/types.ts';
  import { agentLabel, AGENTS, AGENT_OPTION_HINTS } from './agents.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { filterBy } from './fuzzy.ts';
  import { mergeModels, models as catalog } from './models.svelte.ts';
  import { createSession } from './session-actions.ts';

  let { project }: { project: { path: string; name: string } } = $props();

  let agent = $state<AgentKind>('claude');
  let query = $state('');
  let previous = $state<PreviousSession[] | null>(null);
  let loadError = $state<string | null>(null);
  let busy = $state(false);
  let opts = $state({ model: '', permission_mode: '', sandbox: '', collaboration_mode: '', reasoning_effort: '', plan_prompt: false });

  /** Los modelos salen del catálogo del servicio (`models_list`); sin `models_v1` valen las sugerencias fijas. */
  const hints = $derived({ ...AGENT_OPTION_HINTS[agent], models: mergeModels(catalog.of(agent)?.models ?? [], AGENT_OPTION_HINTS[agent].models) });

  $effect(() => {
    const kind = agent;
    untrack(() => void catalog.load(rt().ipc, kind));
  });
  const shown = $derived(filterBy(query, previous ?? [], (p) => p.label));

  onMount(async () => {
    try {
      previous = await rt().ipc.call('sessions_previous', { cwd: project.path });
    } catch (e) {
      previous = [];
      loadError = toIpcError(e).message;
    }
  });

  /** Solo viajan las opciones que el agente elegido admite y el usuario rellenó. */
  function picked(): Partial<AgentCfg> {
    const out: Partial<AgentCfg> = { model: opts.model.trim(), permission_mode: opts.permission_mode.trim(), plan_prompt: opts.plan_prompt };
    if (agent === 'codex') {
      out.sandbox = opts.sandbox.trim();
      out.collaboration_mode = opts.collaboration_mode.trim();
      out.reasoning_effort = opts.reasoning_effort.trim();
    }
    return out;
  }

  async function launch(resume?: PreviousSession): Promise<void> {
    if (busy) return;
    busy = true;
    const kind: AgentKind = resume ? (resume.provider === 'cursor' ? 'cursor' : 'claude') : agent;
    const id = await createSession(kind, project.path, resume ? { resume: resume.id } : { options: picked() });
    busy = false;
    if (id) dialogs.close();
  }
</script>

<Dialog title="Nueva sesión" subtitle={project.path} onclose={() => dialogs.close()} width={620} focus="input[name='agent']:checked">
  <form onsubmit={(e) => { e.preventDefault(); void launch(); }} class="sl">
    <fieldset class="sl__agents">
      <legend class="sl__label">Agente</legend>
      {#each AGENTS as a (a.id)}
        <label class="sl__agent hv" data-on={agent === a.id}>
          <input type="radio" name="agent" value={a.id} checked={agent === a.id} onchange={() => (agent = a.id)} />
          <span class="agent-badge" aria-hidden="true">{a.initial}</span>
          <span class="sl__agent-text"><span class="sl__agent-name">{a.name}</span><span class="sl__agent-desc">{a.description}</span></span>
        </label>
      {/each}
    </fieldset>

    <details class="sl__opts">
      <summary>Opciones de lanzamiento</summary>
      <div class="sl__grid">
        <label class="sl__field"><span class="sl__label">Modelo</span><input class="field" name="model" bind:value={opts.model} list="sl-models" placeholder="el de la configuración" autocomplete="off" spellcheck="false" /></label>
        <label class="sl__field"><span class="sl__label">Modo de permisos</span><input class="field" name="permission_mode" bind:value={opts.permission_mode} list="sl-modes" placeholder="el de la configuración" autocomplete="off" spellcheck="false" /></label>
        {#if agent === 'codex'}
          <label class="sl__field"><span class="sl__label">Sandbox</span><input class="field" name="sandbox" bind:value={opts.sandbox} list="sl-sandbox" placeholder="el de la configuración" autocomplete="off" spellcheck="false" /></label>
          <label class="sl__field"><span class="sl__label">Colaboración</span><input class="field" name="collaboration_mode" bind:value={opts.collaboration_mode} list="sl-collab" placeholder="el de la configuración" autocomplete="off" spellcheck="false" /></label>
          <label class="sl__field"><span class="sl__label">Razonamiento</span><input class="field" name="reasoning_effort" bind:value={opts.reasoning_effort} list="sl-effort" placeholder="el de la configuración" autocomplete="off" spellcheck="false" /></label>
        {/if}
        <label class="sl__check"><input type="checkbox" name="plan_prompt" bind:checked={opts.plan_prompt} /> Pedir plan antes de actuar</label>
      </div>
      <datalist id="sl-models">{#each hints.models as m}<option value={m}></option>{/each}</datalist>
      <datalist id="sl-modes">{#each hints.modes as m}<option value={m}></option>{/each}</datalist>
      <datalist id="sl-sandbox">{#each hints.sandbox as m}<option value={m}></option>{/each}</datalist>
      <datalist id="sl-collab">{#each hints.collaboration as m}<option value={m}></option>{/each}</datalist>
      <datalist id="sl-effort">{#each hints.effort as m}<option value={m}></option>{/each}</datalist>
    </details>

    <section class="sl__prev" aria-labelledby="sl-prev-title">
      <h3 id="sl-prev-title" class="sl__label"><ClockCounterClockwise size={14} aria-hidden="true" /> Retomar una sesión anterior</h3>
      {#if previous === null}
        <Skeleton lines={3} label="Buscando sesiones anteriores" />
      {:else}
        {#if loadError}<p class="sl__error" role="alert">{loadError}</p>{/if}
        {#if previous.length === 0}
          <p class="sl__empty">Este proyecto aún no tiene sesiones anteriores de Claude ni de Cursor.</p>
        {:else}
          <div class="sl__search">
            <MagnifyingGlass size={14} aria-hidden="true" />
            <input class="sl__search-input" type="text" aria-label="Buscar sesión anterior" placeholder="Filtrar por título" bind:value={query} autocomplete="off" spellcheck="false" />
          </div>
          <ul class="sl__list" aria-label="Sesiones anteriores">
            {#each shown as p (p.id)}
              <li>
                <button class="sl__prev-row hv" type="button" disabled={busy} onclick={() => void launch(p)}>
                  <span class="agent-badge" aria-hidden="true">{agentLabel(p.provider === 'cursor' ? 'cursor' : 'claude')[0]}</span>
                  <span class="sl__prev-title">{p.label || 'Sin título'}</span>
                </button>
              </li>
            {:else}
              <li class="sl__empty">Ninguna coincide con «{query}».</li>
            {/each}
          </ul>
        {/if}
      {/if}
    </section>
    <button class="sr-only" type="submit" tabindex="-1">Crear</button>
  </form>

  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cancelar</button>
    <button class="btn btn--primary" type="button" disabled={busy} onclick={() => void launch()}>Nueva sesión con {agentLabel(agent)} <span class="kbd">Enter</span></button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .sl { display: grid; gap: var(--space-4); }
    .sl__label { display: flex; align-items: center; gap: 6px; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .sl__agents { display: grid; gap: var(--space-2); border: 0; padding: 0; min-width: 0; }
    .sl__agents .sl__label { margin-bottom: var(--space-1); padding: 0; }
    .sl__agent { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); cursor: pointer; background: var(--surface-1); }
    .sl__agent[data-on='true'] { border-color: var(--accent); background: var(--accent-soft); }
    .sl__agent input { accent-color: var(--accent); color-scheme: inherit; }
    .sl__agent-text { display: grid; gap: 1px; min-width: 0; }
    .sl__agent-name { font-size: var(--fs-3); font-weight: 600; }
    .sl__agent-desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .sl__opts summary { cursor: pointer; font-size: var(--fs-2); color: var(--fg-muted); }
    .sl__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); margin-top: var(--space-3); }
    .sl__field { display: grid; gap: 4px; }
    .sl__check { grid-column: 1 / -1; display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-2); }
    .sl__check input { accent-color: var(--accent); color-scheme: inherit; }
    .sl__prev { display: grid; gap: var(--space-2); }
    .sl__search { display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-3); min-height: var(--control-h); color: var(--fg-muted); background: var(--field-bg); border: var(--field-border); border-radius: var(--btn-radius); }
    .sl__search:focus-within { outline: 2px solid var(--focus); outline-offset: 1px; }
    .sl__search-input { flex: 1; min-width: 0; background: transparent; border: 0; outline: none; color: var(--fg); font-size: var(--fs-2); }
    .sl__list { display: grid; gap: 1px; max-height: 22vh; overflow-y: auto; }
    .sl__prev-row { display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: 6px var(--space-3); text-align: left; border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .sl__prev-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sl__empty { font-size: var(--fs-2); color: var(--fg-muted); }
    .sl__error { font-size: var(--fs-2); color: var(--danger); }
  }
</style>
