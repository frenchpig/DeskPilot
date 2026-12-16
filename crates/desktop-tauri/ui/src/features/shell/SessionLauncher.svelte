<script lang="ts">
  import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import { onMount, untrack } from 'svelte';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import type { AgentCfg } from '../../lib/ipc/gen/AgentCfg.ts';
  import type { PreviousSession } from '../../lib/ipc/types.ts';
  import { connection, rt } from '../../lib/stores/index.ts';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import type { AgentKind } from '../../lib/types.ts';
  import AgentMark from './AgentMark.svelte';
  import { agentFromProvider, agentLabel, AGENTS, AGENT_OPTION_HINTS } from './agents.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { filterBy } from './fuzzy.ts';
  import { mergeModels, models as catalog } from './models.svelte.ts';
  import { createSession, type CreateError } from './session-actions.ts';

  let { project }: { project: { path: string; name: string } } = $props();

  let agent = $state<AgentKind>('claude');
  let query = $state('');
  let previous = $state<PreviousSession[] | null>(null);
  let loadError = $state<string | null>(null);
  let busy = $state(false);
  let createError = $state<CreateError | null>(null);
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

  type OptKey = 'model' | 'permission_mode' | 'sandbox' | 'collaboration_mode' | 'reasoning_effort';

  /** Lista cerrada de lo que el servicio ofrece; sin catálogo (servicio antiguo) queda un campo de texto. */
  function setOpt(key: OptKey, value: string): void {
    opts[key] = value;
  }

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
    createError = null;
    const kind: AgentKind = resume ? agentFromProvider(resume.provider) : agent;
    const onError = (error: CreateError): void => {
      createError = error;
    };
    const id = await createSession(kind, project.path, resume ? { resume: resume.id, onError } : { options: picked(), onError });
    busy = false;
    if (id) dialogs.close();
  }
</script>

<Dialog name="launcher" title="Nueva sesión" subtitle={project.path} onclose={() => dialogs.close()} width={620} focus="input[name='agent']:checked">
  <form onsubmit={(e) => { e.preventDefault(); void launch(); }} class="sl">
    {#if createError}
      <div class="sl__fail" role="alert">
        <p class="sl__fail-text">{createError.text}</p>
        {#if createError.detail}<p class="sl__fail-detail">{createError.detail}</p>{/if}
      </div>
    {/if}
    <fieldset class="sl__agents">
      <legend class="sl__label">Agente</legend>
      {#each AGENTS.filter((a) => a.id !== 'cursor' || connection.cursorAvailable) as a (a.id)}
        <label class="sl__agent hv" data-on={agent === a.id}>
          <input type="radio" name="agent" value={a.id} checked={agent === a.id} onchange={() => (agent = a.id)} />
          <span class="agent-badge" aria-hidden="true"><AgentMark agent={a.id} /></span>
          <span class="sl__agent-text"><span class="sl__agent-name">{a.name}</span><span class="sl__agent-desc">{a.description}</span></span>
        </label>
      {/each}
    </fieldset>

    <details class="sl__opts">
      <summary>Opciones de lanzamiento</summary>
      <div class="sl__grid">
        {@render choice('model', 'Modelo', hints.models, catalog.of(agent)?.default ?? '')}
        {@render choice('permission_mode', 'Modo de permisos', hints.modes, '')}
        {#if agent === 'codex'}
          {@render choice('sandbox', 'Sandbox', hints.sandbox, '')}
          {@render choice('collaboration_mode', 'Colaboración', hints.collaboration, '')}
          {@render choice('reasoning_effort', 'Razonamiento', hints.effort, '')}
        {/if}
        <label class="sl__check"><input type="checkbox" name="plan_prompt" bind:checked={opts.plan_prompt} /> Pedir plan antes de actuar</label>
      </div>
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
                  <span class="agent-badge" aria-hidden="true"><AgentMark agent={agentFromProvider(p.provider)} /></span>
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
    <button class="btn btn--primary" type="button" disabled={busy} aria-busy={busy} onclick={() => void launch()}>{busy ? 'Creando…' : `Nueva sesión con ${agentLabel(agent)}`} <span class="kbd">Enter</span></button>
  {/snippet}
</Dialog>

{#snippet choice(key: OptKey, label: string, options: readonly string[], fallback: string)}
  <label class="sl__field">
    <span class="sl__label">{label}</span>
    {#if options.length > 0}
      <select class="field" name={key} value={opts[key]} onchange={(e) => setOpt(key, e.currentTarget.value)}>
        <option value="">Predeterminado{fallback ? ` (${fallback})` : ''}</option>
        {#each options as option (option)}<option value={option}>{option}</option>{/each}
      </select>
    {:else}
      <input class="field" name={key} value={opts[key]} oninput={(e) => setOpt(key, e.currentTarget.value)} placeholder="Predeterminado" autocomplete="off" spellcheck="false" />
    {/if}
  </label>
{/snippet}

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
    .sl__fail { display: grid; gap: 2px; padding: var(--space-2) var(--space-3); border: 1px solid var(--danger); border-radius: var(--btn-radius); }
    .sl__fail-text { font-size: var(--fs-2); color: var(--danger); }
    .sl__fail-detail { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow-wrap: anywhere; }
  }
</style>
