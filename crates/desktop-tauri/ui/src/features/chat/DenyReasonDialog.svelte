<script lang="ts">
  import Dialog from '../shell/Dialog.svelte';

  interface Props {
    /** Herramienta o plan que se deniega (contexto en el subtítulo). */
    tool: string;
    /** `plan`: «Qué cambiar del plan»; si no, «Motivo para denegar». */
    plan?: boolean;
    onsubmit: (reason: string) => void;
    oncancel: () => void;
  }
  let { tool, plan = false, onsubmit, oncancel }: Props = $props();

  let reason = $state('');
  const label = $derived(plan ? 'Qué cambiar del plan' : 'Motivo para denegar');

  function submit(): void {
    onsubmit(reason.trim());
  }

  /** Ctrl+Enter envía; Enter solo hace salto de línea. */
  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  }
</script>

<Dialog name="deny" title={label} subtitle={tool} width={520} onclose={oncancel} focus="#deny-reason">
  <label class="dr">
    <span class="dr__label">{plan ? 'El agente recibirá tus cambios y volverá a proponer el plan.' : 'El agente verá este motivo. Puedes dejarlo vacío.'}</span>
    <textarea id="deny-reason" class="field dr__area" rows="4" bind:value={reason} {onkeydown} placeholder={plan ? 'Por ejemplo: separa la migración en dos pasos' : 'Por ejemplo: no toques los archivos de producción'}></textarea>
  </label>
  {#snippet footer()}
    <button class="btn" type="button" onclick={oncancel}>Volver</button>
    <button class="btn btn--danger" type="button" disabled={plan && !reason.trim()} onclick={submit}>{plan ? 'Pedir cambios' : 'Denegar'} <span class="kbd">Ctrl Enter</span></button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .dr { display: grid; gap: var(--space-2); }
    .dr__label { font-size: var(--fs-2); color: var(--fg-muted); }
    .dr__area { resize: vertical; min-height: 96px; line-height: 1.5; }
  }
</style>
