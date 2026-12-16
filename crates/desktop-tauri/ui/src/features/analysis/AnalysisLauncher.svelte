<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { rt, sessions } from '../../lib/stores/index.ts';
  import Dialog from '../shell/Dialog.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { projects } from '../shell/projects.svelte.ts';
  import type { CreateError } from '../shell/session-actions.ts';
  import { launchAnalysis } from './launch.ts';
  import { AUDIT_TARGETS, buildCommand, defaultForm, FRONTS, IMPROVE_MODES, KINDS, LENSES, MAX_GOAL_CHARS, MAX_LENSES, type Choice } from './prompt.ts';

  let { project: initial }: { project?: { path: string; name: string } } = $props();

  /** Ruta sin barra final, para comparar entradas del catálogo con la de la sesión. */
  const trim = (path: string): string => path.replace(/[\\/]+$/, '') || path;

  // El diálogo se recrea en cada apertura: el proyecto inicial (o el de la sesión activa) se fija una vez.
  const start = untrack(() => {
    const path = initial?.path ?? sessions.active?.cwd;
    if (!path) return null;
    const clean = trim(path);
    return { path: clean, name: initial?.name ?? (clean.split(/[\\/]/).pop() || clean) };
  });
  let form = $state(defaultForm());
  let projectPath = $state(start?.path ?? '');
  let busy = $state(false);
  let createError = $state<CreateError | null>(null);

  onMount(() => void projects.load(rt().ipc));

  /** Proyectos del catálogo más el inicial si no estuviera (p. ej. abierto sin registrar); se mantiene aunque se elija otro. */
  const options = $derived.by(() => {
    const list = projects.items.map((p) => ({ path: trim(p.path), name: p.name }));
    if (start && !list.some((p) => p.path === start.path)) list.unshift(start);
    return list;
  });
  const result = $derived(projectPath ? buildCommand(form, projectPath) : ({ ok: false, error: 'Elige un proyecto.' } as const));
  const functional = $derived(form.kind === 'mejoras' && form.mode === 'funcional');
  const scopeHint = $derived(functional ? 'Obligatorio: módulo («misiones») o carpeta (src/missions)' : 'Vacío = proyecto entero; o una carpeta (src/missions) o módulo');

  /** Marca o desmarca un id en la lista de lentes o frentes. */
  function toggle(list: 'lenses' | 'fronts', id: string, on: boolean): void {
    form[list] = on ? [...form[list], id] : form[list].filter((x) => x !== id);
  }

  async function launch(): Promise<void> {
    if (busy || !result.ok) return;
    busy = true;
    createError = null;
    const launched = await launchAnalysis(projectPath, result.command, { onError: (e) => (createError = e) });
    busy = false;
    if (launched) dialogs.close();
  }
</script>

<Dialog name="analysis" title="Buscar mejoras o auditar" subtitle="Claude analiza el proyecto y escribe un informe; no toca el código." onclose={() => dialogs.close()} width={680} focus="input[name='kind']:checked">
  <form onsubmit={(e) => { e.preventDefault(); void launch(); }} class="an">
    {#if createError}
      <div class="an__fail" role="alert">
        <p class="an__fail-text">{createError.text}</p>
        {#if createError.detail}<p class="an__fail-detail">{createError.detail}</p>{/if}
      </div>
    {/if}

    <label class="an__field">
      <span class="an__label">Proyecto</span>
      <select class="field" name="project" bind:value={projectPath}>
        {#if !projectPath}<option value="" disabled>{options.length === 0 ? 'Sin proyectos' : 'Elige un proyecto'}</option>{/if}
        {#each options as p (p.path)}<option value={p.path}>{p.name} — {p.path}</option>{/each}
      </select>
    </label>

    {@render cards('kind', 'Tipo', KINDS, form.kind, (v) => (form.kind = v as typeof form.kind))}

    {#if form.kind === 'mejoras'}
      {@render cards('mode', 'Modo', IMPROVE_MODES, form.mode, (v) => (form.mode = v as typeof form.mode))}
    {:else}
      {@render cards('target', 'Qué se audita', AUDIT_TARGETS, form.target, (v) => (form.target = v as typeof form.target))}
      <label class="an__check"><input type="checkbox" name="quick" bind:checked={form.quick} /> <span><b>Rápida</b> — solo verificación y un analista de código y seguridad.</span></label>
    {/if}

    {#if form.kind === 'mejoras' && !functional}
      {@render checks('lenses', `Enfoque (máximo ${MAX_LENSES})`, LENSES, form.lenses)}
    {:else if functional}
      <p class="an__note">En modo funcional el número de analistas (1–3) se decide según el tamaño del módulo y si tiene interfaz.</p>
    {:else if !form.quick}
      {@render checks('fronts', 'Frentes', FRONTS, form.fronts)}
    {/if}

    <label class="an__field">
      <span class="an__label">{form.kind === 'mejoras' ? 'Qué quieres mejorar' : 'Qué te preocupa'} <span class="an__opt">(opcional)</span></span>
      <textarea class="field an__goal" name="goal" rows="2" maxlength={MAX_GOAL_CHARS} bind:value={form.goal} placeholder="Por ejemplo: que crear misiones sea más rápido y no se pierda trabajo al cancelar"></textarea>
    </label>

    {#if !(form.kind === 'auditoria' && form.target === 'sistema')}
      <label class="an__field">
        <span class="an__label">Alcance</span>
        <input class="field" name="scope" bind:value={form.scope} placeholder={scopeHint} autocomplete="off" spellcheck="false" />
      </label>
    {/if}

    {#if form.kind === 'mejoras'}
      <label class="an__check"><input type="checkbox" name="exhaustive" bind:checked={form.exhaustive} /> <span><b>Exhaustivo</b> — más hallazgos por analista (más lento y costoso).</span></label>
    {/if}

    <div class="an__preview">
      <span class="an__label">Se enviará</span>
      {#if result.ok}<code class="an__cmd">{result.command}</code>{/if}
      <p class="an__error" role="status">{result.ok ? '' : result.error}</p>
    </div>
    <button class="sr-only" type="submit" tabindex="-1">Lanzar</button>
  </form>

  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cancelar</button>
    <button class="btn btn--primary" type="button" disabled={busy || !result.ok} aria-busy={busy} onclick={() => void launch()}>{busy ? 'Lanzando…' : 'Lanzar análisis'} <span class="kbd">Enter</span></button>
  {/snippet}
</Dialog>

{#snippet cards(name: string, label: string, choices: readonly Choice[], value: string, set: (v: string) => void)}
  <fieldset class="an__cards">
    <legend class="an__label">{label}</legend>
    {#each choices as c (c.id)}
      <label class="an__card hv" data-on={value === c.id}>
        <input type="radio" {name} value={c.id} checked={value === c.id} onchange={() => set(c.id)} />
        <span class="an__text"><span class="an__name">{c.name}</span><span class="an__desc">{c.description}</span></span>
      </label>
    {/each}
  </fieldset>
{/snippet}

{#snippet checks(list: 'lenses' | 'fronts', label: string, choices: readonly Choice[], chosen: string[])}
  <fieldset class="an__checks">
    <legend class="an__label">{label}</legend>
    {#each choices as c (c.id)}
      <label class="an__opt-row hv">
        <input type="checkbox" name={list} value={c.id} checked={chosen.includes(c.id)} onchange={(e) => toggle(list, c.id, e.currentTarget.checked)} />
        <span class="an__text"><span class="an__name">{c.name}</span><span class="an__desc">{c.description}</span></span>
      </label>
    {/each}
  </fieldset>
{/snippet}

<style>
  @layer components {
    .an { display: grid; gap: var(--space-4); }
    .an__label { display: flex; align-items: center; gap: 6px; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .an__opt { font-weight: 400; text-transform: none; letter-spacing: normal; }
    .an__field { display: grid; gap: 4px; }
    .an__goal { resize: vertical; min-height: 3.2em; }
    .an__cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); border: 0; padding: 0; min-width: 0; }
    .an__cards .an__label { grid-column: 1 / -1; margin-bottom: var(--space-1); padding: 0; }
    .an__card { display: flex; align-items: flex-start; gap: var(--space-3); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); cursor: pointer; background: var(--surface-1); }
    .an__card[data-on='true'] { border-color: var(--accent); background: var(--accent-soft); }
    .an__checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px var(--space-3); border: 0; padding: 0; min-width: 0; }
    .an__checks .an__label { grid-column: 1 / -1; margin-bottom: var(--space-1); padding: 0; }
    .an__opt-row { display: flex; align-items: flex-start; gap: var(--space-2); padding: 4px var(--space-2); border-radius: var(--btn-radius); cursor: pointer; }
    .an__card input, .an__opt-row input, .an__check input { accent-color: var(--accent); color-scheme: inherit; margin-top: 3px; }
    .an__text { display: grid; gap: 1px; min-width: 0; }
    .an__name { font-size: var(--fs-2); font-weight: 600; }
    .an__desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .an__check { display: flex; align-items: flex-start; gap: var(--space-2); font-size: var(--fs-2); }
    .an__note { font-size: var(--fs-2); color: var(--fg-muted); }
    .an__preview { display: grid; gap: 4px; }
    .an__cmd { display: block; padding: var(--space-2) var(--space-3); font-family: var(--font-mono); font-size: var(--fs-1); background: var(--surface-1); border: 1px solid var(--line); border-radius: var(--btn-radius); overflow-wrap: anywhere; }
    .an__error { font-size: var(--fs-2); color: var(--danger); }
    .an__fail { display: grid; gap: 2px; padding: var(--space-2) var(--space-3); border: 1px solid var(--danger); border-radius: var(--btn-radius); }
    .an__fail-text { font-size: var(--fs-2); color: var(--danger); }
    .an__fail-detail { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow-wrap: anywhere; }
  }
</style>
