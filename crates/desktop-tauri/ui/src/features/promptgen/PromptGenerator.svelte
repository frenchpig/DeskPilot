<script lang="ts">
  import Dialog from '../shell/Dialog.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { PromptGenerator } from './generator.svelte.ts';
  import { PROMPT_KINDS } from './kinds.ts';

  const gen = new PromptGenerator();
  const loading = $derived(gen.status === 'loading');
  const canGenerate = $derived(!loading && gen.problem === null);

  /** Ctrl+Enter o Cmd+Enter genera desde el campo de la idea. */
  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void gen.generate();
    }
  }
</script>

<Dialog title="Generador de prompts" subtitle="Convierte una idea en un prompt estructurado. No es un chat: no guarda nada." onclose={() => dialogs.close()} width={680} focus="#pg-idea">
  <form class="pg" onsubmit={(e) => { e.preventDefault(); void gen.generate(); }}>
    <label class="pg__field">
      <span class="pg__label">Tu idea</span>
      <textarea id="pg-idea" class="field pg__idea" name="idea" rows="4" bind:value={gen.idea} {onkeydown} aria-describedby="pg-hint" placeholder="Por ejemplo: una función que valide RUT chilenos y devuelva el motivo del error"></textarea>
      <span id="pg-hint" class="pg__hint">Ctrl+Enter para generar.</span>
    </label>

    <fieldset class="pg__kinds">
      <legend class="pg__label">Tipo de prompt</legend>
      {#each PROMPT_KINDS as k (k.id)}
        <label class="pg__kind hv" data-on={gen.kind === k.id}>
          <input type="radio" name="kind" value={k.id} checked={gen.kind === k.id} onchange={() => (gen.kind = k.id)} />
          <span class="pg__text"><span class="pg__name">{k.name}</span><span class="pg__desc">{k.description}</span></span>
        </label>
      {/each}
    </fieldset>
    <button class="sr-only" type="submit" tabindex="-1">Generar</button>
  </form>

  <section class="pg__result" aria-labelledby="pg-result-title" aria-busy={loading}>
    <h3 id="pg-result-title" class="pg__label">Prompt generado</h3>
    {#if loading}
      <p class="pg__state" role="status">Generando el prompt…</p>
    {:else if gen.status === 'error'}
      <p class="pg__error" role="alert">{gen.error}</p>
    {:else if gen.status === 'done'}
      <textarea class="field pg__out" readonly rows="12" aria-label="Prompt generado" value={gen.result}></textarea>
    {:else}
      <p class="pg__state">El prompt aparecerá aquí.</p>
    {/if}
  </section>

  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cerrar</button>
    <button class="btn" type="button" disabled={gen.status !== 'done'} onclick={() => void gen.copy()}>Copiar</button>
    <button class="btn btn--primary" type="button" disabled={!canGenerate} aria-busy={loading} onclick={() => void gen.generate()}>
      {loading ? 'Generando…' : gen.status === 'done' ? 'Generar de nuevo' : 'Generar prompt'}
    </button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .pg { display: grid; gap: var(--space-4); }
    .pg__field { display: grid; gap: 4px; }
    .pg__label { display: flex; align-items: center; gap: 6px; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .pg__hint { font-size: var(--fs-1); color: var(--fg-muted); }
    .pg__idea { resize: vertical; min-height: 5em; }
    .pg__kinds { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); border: 0; padding: 0; min-width: 0; }
    .pg__kinds .pg__label { grid-column: 1 / -1; margin-bottom: var(--space-1); padding: 0; }
    .pg__kind { display: flex; align-items: flex-start; gap: var(--space-3); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); cursor: pointer; background: var(--surface-1); }
    .pg__kind[data-on='true'] { border-color: var(--accent); background: var(--accent-soft); }
    .pg__kind input { accent-color: var(--accent); color-scheme: inherit; margin-top: 3px; }
    .pg__text { display: grid; gap: 1px; min-width: 0; }
    .pg__name { font-size: var(--fs-2); font-weight: 600; }
    .pg__desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .pg__result { display: grid; gap: var(--space-2); }
    .pg__state { font-size: var(--fs-2); color: var(--fg-muted); }
    .pg__error { font-size: var(--fs-2); color: var(--danger); overflow-wrap: anywhere; }
    .pg__out { resize: vertical; max-height: 40vh; font-family: var(--font-mono); font-size: var(--fs-2); }
  }
</style>
