<script lang="ts">
  import X from 'phosphor-svelte/lib/X';
  import { palette } from '../../lib/stores/index.ts';

  const toast = $derived(palette.toast);
  let host = $state<HTMLDivElement>();

  /**
   * Con un aviso a la vista, el anfitrión entra en la capa superior del documento (`popover`): un diálogo modal
   * (`showModal`) también vive ahí y, sin esto, taparía el aviso por mucho z-index que tenga.
   */
  $effect(() => {
    if (!host || typeof host.showPopover !== 'function') return;
    if (toast && !host.matches(':popover-open')) host.showPopover();
    else if (!toast && host.matches(':popover-open')) host.hidePopover();
  });

  /** Ejecuta la acción del aviso (p. ej. «Deshacer») y lo cierra. */
  function act(): void {
    const run = toast?.action?.run;
    palette.dismiss();
    run?.();
  }
</script>

<!-- Los errores se anuncian al instante (alert) y no se apagan solos; lo informativo es un status educado. -->
<div class="notice-host" data-region="notices" popover="manual" bind:this={host} aria-live={toast?.tone === 'danger' ? 'assertive' : 'polite'}>
  {#if toast}
    <div class="notice pop" data-role="toast" data-tone={toast.tone} role={toast.tone === 'danger' ? 'alert' : 'status'}>
      {#if toast.tone === 'danger'}
        {#await import('phosphor-svelte/lib/WarningCircle') then icon}
          <icon.default size={16} weight="fill" aria-hidden="true" />
        {:catch}{/await}
      {/if}
      <span class="notice__text">{toast.text}</span>
      {#if toast.action}<button class="btn" type="button" onclick={act}>{toast.action.label}</button>{/if}
      <button class="btn btn--icon notice__close" type="button" aria-label="Descartar el aviso" onclick={() => palette.dismiss()}><X size={14} weight="bold" aria-hidden="true" /></button>
    </div>
  {/if}
</div>

<style>
  @layer components {
    .notice-host { position: fixed; inset: auto auto calc(var(--status-h) + var(--space-4)) 50%; z-index: var(--z-popover); transform: translateX(-50%); width: max-content; max-width: min(92vw, 70ch); margin: 0; padding: 0; border: 0; overflow: visible; background: transparent; color: inherit; pointer-events: none; }    .notice { pointer-events: auto; display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); font-size: var(--fs-2); color: var(--fg); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 18px 50px -16px rgba(0, 0, 0, 0.6); }
    .notice[data-tone='info'] { border-color: var(--accent); }
    .notice[data-tone='danger'] { color: var(--danger); border-color: var(--danger); }
    .notice__text { min-width: 0; overflow-wrap: anywhere; }
    .notice__close { flex: none; width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; color: inherit; }
  }
</style>
