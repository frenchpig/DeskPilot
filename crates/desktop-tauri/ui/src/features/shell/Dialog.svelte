<script lang="ts">
  import X from 'phosphor-svelte/lib/X';
  import { onMount, type Snippet } from 'svelte';
  import { lastInputWasTouch } from '../../lib/dom/input-kind.ts';
  import { isBackdropDismiss } from './dialog-dismiss.ts';

  interface Props {
    title: string;
    /** Se llama al cerrar con Esc, la cruz o un clic en el fondo. */
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
    /** Ancho máximo en px. */
    width?: number;
    /** Texto breve bajo el título (contexto: carpeta, sesión). */
    subtitle?: string;
    /** Elemento que recibe el foco al abrir; por defecto, el primer control. */
    focus?: string;
    /** Nombre del diálogo en el vocabulario del revamp (`data-dialog`): `launcher`, `rename`, `close`… */
    name?: string;
  }
  /** Momentos (ms tras abrir) en que se descarta un estilo de entrada que haya quedado a medias. */
  const SETTLE_CHECKS_MS = [1500, 3000];
  let { title, onclose, children, footer, width = 560, subtitle, focus, name }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  /** Destino del último `pointerdown`: el fondo solo cierra si la pulsación también empezó en él. */
  let pressed: EventTarget | null = null;
  const titleId = `dlg-${Math.random().toString(36).slice(2, 8)}`;

  onMount(() => {
    dialog?.showModal();
    const target = focus ? dialog?.querySelector<HTMLElement>(focus) : null;
    // Con el dedo no se enfoca un campo de texto: Windows levantaría el teclado táctil y taparía el diálogo.
    if (!(lastInputWasTouch() && target?.matches('input, textarea, [contenteditable]'))) target?.focus();
    // Red de seguridad: si dos coreografías de piel animan este diálogo a la vez, al revertir pueden dejar `opacity`
    // casi en 0 en línea (invisible pero clicable). Pasada la entrada, ningún diálogo abierto debe conservar ese estilo.
    const settle = SETTLE_CHECKS_MS.map((ms) => window.setTimeout(() => {
      if (Number.parseFloat(dialog?.style.opacity || '1') < 1) dialog?.style.removeProperty('opacity');
      if (dialog?.style.transform) dialog.style.removeProperty('transform');
    }, ms));
    return () => {
      settle.forEach(window.clearTimeout);
      dialog?.close();
    };
  });

  /** Esc: se cierra por el estado, no por el navegador, para que los stores no queden desfasados. */
  function oncancel(e: Event): void {
    e.preventDefault();
    onclose();
  }
</script>

<dialog
  class="dlg pop"
  data-dialog={name}
  bind:this={dialog}
  aria-labelledby={titleId}
  style:--dlg-w="{width}px"
  {oncancel}
  onpointerdown={(e) => { pressed = e.target; }}
  onclick={(e) => { const press = pressed; pressed = null; if (isBackdropDismiss(press, e.target, dialog)) onclose(); }}
>
  <header class="dlg__head" data-role="dialog-head">
    <div class="dlg__titles">
      <h2 id={titleId} class="dlg__title">{title}</h2>
      {#if subtitle}<p class="dlg__sub">{subtitle}</p>{/if}
    </div>
    <button class="btn btn--icon" type="button" aria-label="Cerrar" onclick={onclose}><X size={16} aria-hidden="true" /></button>
  </header>
  <div class="dlg__body" data-role="dialog-body">{@render children()}</div>
  {#if footer}<footer class="dlg__foot">{@render footer()}</footer>{/if}
</dialog>

<style>
  @layer components {
    .dlg { position: fixed; top: 12vh; margin: 0 auto; width: min(var(--dlg-w), calc(100vw - 32px)); max-height: 76vh; padding: 0; display: flex; flex-direction: column; color: var(--fg); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 30px 80px -20px rgba(0, 0, 0, 0.6); overflow: hidden; }
    .dlg:not([open]) { display: none; }
    .dlg::backdrop { background: var(--scrim, rgba(0, 0, 0, 0.5)); }
    .dlg__head { flex: none; display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--line); }
    .dlg__titles { min-width: 0; display: grid; gap: 2px; }
    .dlg__title { font-size: var(--fs-4); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .dlg__sub { font-size: var(--fs-1); color: var(--fg-muted); font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dlg__body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--space-3) var(--space-4); display: grid; gap: var(--space-3); align-content: start; }
    .dlg__foot { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: var(--space-2); padding: var(--space-3) var(--space-4); border-top: 1px solid var(--line); }
  }
</style>
