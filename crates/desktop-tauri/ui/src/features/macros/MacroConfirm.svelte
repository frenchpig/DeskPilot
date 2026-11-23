<script lang="ts">
  import Warning from 'phosphor-svelte/lib/Warning';
  import { onDestroy } from 'svelte';
  import Dialog from '../shell/Dialog.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { macrosUi } from './ui.svelte.ts';

  /**
   * Confirmación previa a una macro con pasos delicados: lista cada paso con lo que hace, tal como se ejecutará, y
   * advierte de los destructivos. El foco empieza en «Cancelar». Esc, la cruz y el fondo cancelan.
   */
  const pending = macrosUi.pending;
  const request = pending?.request;
  const risky = request?.steps.some((s) => s.destructive) ?? false;

  /** Cierra respondiendo; si el diálogo se desmonta sin respuesta (otro lo sustituye) cuenta como cancelar. */
  function answer(ok: boolean): void {
    macrosUi.settle(ok);
    dialogs.close();
  }

  onDestroy(() => macrosUi.settle(false));
</script>

{#if request}
  <Dialog name="confirm" title="Confirmar macro" subtitle={request.macro} width={560} onclose={() => answer(false)} focus="#macro-cancel">
    {#if pending?.description}<p class="mc__desc">{pending.description}</p>{/if}
    <p class="mc__lead">{risky ? 'Esta macro hará lo siguiente y no se puede deshacer. Revisa cada paso antes de continuar:' : 'Esta macro ejecutará estos comandos en tu terminal:'}</p>
    <ol class="mc__steps" aria-label="Pasos que piden confirmación">
      {#each request.steps as step (step.index)}
        <li class="mc__step" data-destructive={step.destructive}>
          {#if step.destructive}<span class="mc__tag"><Warning size={12} weight="bold" aria-hidden="true" />Destructivo</span>{/if}
          <code class="mc__cmd">{step.label}</code>
          {#if step.destructive}<span class="mc__note">Puede borrar o reescribir trabajo.</span>{/if}
        </li>
      {/each}
    </ol>
    {#snippet footer()}
      <button id="macro-cancel" class="btn" type="button" onclick={() => answer(false)}>Cancelar</button>
      <button class="btn" class:btn--danger={risky} class:btn--primary={!risky} type="button" onclick={() => answer(true)}>{risky ? 'Entiendo, ejecutar' : 'Ejecutar'}</button>
    {/snippet}
  </Dialog>
{/if}

<style>
  @layer components {
    .mc__desc, .mc__lead { margin: 0; font-size: var(--fs-2); }
    .mc__desc { color: var(--fg-muted); }
    .mc__steps { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
    .mc__step { display: grid; gap: var(--space-1); padding: var(--space-2) var(--space-3); background: var(--surface-1, var(--surface-2)); border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .mc__step[data-destructive='true'] { border-color: var(--danger); }
    .mc__tag { display: inline-flex; align-items: center; gap: var(--space-1); justify-self: start; font-size: var(--fs-1); font-weight: 700; color: var(--danger); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .mc__cmd { font-family: var(--font-mono); font-size: var(--fs-1); overflow-wrap: anywhere; white-space: pre-wrap; }
    .mc__note { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
