<script lang="ts">
  import Warning from 'phosphor-svelte/lib/Warning';
  import { onMount } from 'svelte';
  import Dialog from '../shell/Dialog.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import type { MacroMode } from './model.ts';
  import { previewMacro } from './preview.ts';
  import type { RunContext } from './runner.ts';
  import { macros } from './store.svelte.ts';
  import { macrosUi } from './ui.svelte.ts';
  import type { VarValues } from './vars.ts';

  /**
   * Vista previa de una macro con los datos de ahora: qué pasos ejecutará, cuáles piden confirmación y qué texto
   * dejará o enviará. Las macros de formulario piden aquí sus datos. «Ejecutar» cierra el diálogo y lanza la macro.
   */
  let { id }: { id: string } = $props();

  const MODE_NOTE: Record<MacroMode, string> = {
    composer: 'Al terminar deja este texto en el compositor, sin enviarlo.',
    send: 'Al terminar envía este mensaje.',
    form: 'Al terminar envía este mensaje, con los datos que escribas.',
    none: 'No escribe ningún mensaje.',
  };

  const macro = $derived(macros.get(id));
  let ctx = $state.raw<RunContext | null>(null);
  let inputs = $state<Record<string, string>>({});

  const data = $derived(macro && ctx ? previewMacro(macro, ctx, $state.snapshot(inputs) as VarValues) : null);
  const showsPrompt = $derived(!!macro && macro.mode !== 'none' && (data?.prompt ?? '') !== '');

  onMount(() => {
    void macrosUi.context().then((c) => { ctx = c; });
  });

  function run(): void {
    if (!macro || !data || data.blocked) return;
    dialogs.close();
    void macrosUi.run(macro.id, $state.snapshot(inputs) as VarValues);
  }
</script>

{#if macro}
  <Dialog title={macro.name} subtitle="Vista previa de la macro" width={620} onclose={() => dialogs.close()} focus={macro.mode === 'form' ? 'input' : '#macro-close'}>
    {#if macro.description}<p class="mp__desc">{macro.description}</p>{/if}
    {#if macro.mode === 'form'}
      <form class="mp__form" onsubmit={(e) => { e.preventDefault(); run(); }}>
        {#each macro.fields as field (field.name)}
          <label class="mp__field">
            <span class="mp__label">{field.label || field.name}{#if field.required} <span class="mp__req" aria-hidden="true">*</span><span class="sr-only">(obligatorio)</span>{/if}</span>
            <input class="field" bind:value={inputs[field.name]} required={field.required} autocomplete="off" spellcheck="false" />
          </label>
        {/each}
        <button class="sr-only" type="submit" tabindex="-1">Ejecutar</button>
      </form>
    {/if}
    {#if !data}
      <p class="mp__status" role="status">Preparando…</p>
    {:else}
      <section class="mp__sec" aria-label="Pasos">
        <h3 class="mp__h">Pasos</h3>
        {#if data.steps.length === 0}
          <p class="mp__none">No tiene pasos: solo prepara el mensaje.</p>
        {:else}
          <ol class="mp__steps">
            {#each data.steps as step, i (i)}
              <li class="mp__step" data-destructive={step.destructive}>
                <code class="mp__cmd">{step.label}</code>
                {#if step.destructive}<span class="mp__tag mp__tag--danger"><Warning size={12} weight="bold" aria-hidden="true" />Destructivo: pide confirmación</span>
                {:else if step.confirm}<span class="mp__tag">Pide confirmación</span>{/if}
              </li>
            {/each}
          </ol>
        {/if}
      </section>
      {#if showsPrompt}
        <section class="mp__sec" aria-label="Mensaje">
          <h3 class="mp__h">Mensaje</h3>
          <pre class="mp__prompt">{data.prompt}</pre>
        </section>
      {/if}
      <p class="mp__note">{MODE_NOTE[macro.mode]}</p>
      {#if data.blocked}<p class="mp__blocked" role="alert">No se puede ejecutar todavía: {data.blocked}</p>{/if}
    {/if}
    {#snippet footer()}
      <button id="macro-close" class="btn" type="button" onclick={() => dialogs.close()}>Cerrar</button>
      <button id="macro-run" class="btn btn--primary" type="button" disabled={!data || data.blocked !== null || macrosUi.running} onclick={run}>Ejecutar</button>
    {/snippet}
  </Dialog>
{:else}
  <Dialog title="Macro no encontrada" width={420} onclose={() => dialogs.close()}>
    <p class="mp__desc">La macro «{id}» ya no existe.</p>
  </Dialog>
{/if}

<style>
  @layer components {
    .mp__desc, .mp__note, .mp__none, .mp__status { margin: 0; font-size: var(--fs-2); color: var(--fg-muted); }
    .mp__form { display: grid; gap: var(--space-2); }
    .mp__field { display: grid; gap: 4px; }
    .mp__label, .mp__h { margin: 0; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .mp__req { color: var(--danger); }
    .mp__sec { display: grid; gap: var(--space-2); }
    .mp__steps { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
    .mp__step { display: grid; gap: var(--space-1); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .mp__step[data-destructive='true'] { border-color: var(--danger); }
    .mp__cmd { font-family: var(--font-mono); font-size: var(--fs-1); overflow-wrap: anywhere; white-space: pre-wrap; }
    .mp__tag { display: inline-flex; align-items: center; gap: var(--space-1); justify-self: start; font-size: var(--fs-1); color: var(--fg-muted); }
    .mp__tag--danger { color: var(--danger); font-weight: 700; }
    .mp__prompt { margin: 0; padding: var(--space-2) var(--space-3); max-height: 30vh; overflow: auto; font-family: var(--font-mono); font-size: var(--fs-1); white-space: pre-wrap; overflow-wrap: anywhere; border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .mp__blocked { margin: 0; font-size: var(--fs-2); color: var(--danger); }
  }
</style>
