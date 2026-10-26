<script lang="ts">
  import { animates, BASE, SCREENS, TOP, type MascotState } from './mascot.ts';

  /** Terminal VT100 del tema ámbar (`mascot.rs::TERMINAL`): cinco estados, dos fotogramas con `steps`. */
  let { state }: { state: MascotState } = $props();

  const frames = $derived(SCREENS[state]);
  const moving = $derived(animates(state));
</script>

<pre class="mascot" data-state={state} data-moving={moving} aria-hidden="true"><span class="mascot__f">{TOP}{'\n'}{frames[0]}{'\n'}{BASE}</span>{#if moving}<span class="mascot__f mascot__f--b">{TOP}{'\n'}{frames[1]}{'\n'}{BASE}</span>{/if}</pre>

<style>
  @layer components {
    .mascot { position: relative; display: inline-block; width: 7ch; height: 3lh; margin: 0; font-size: var(--fs-2); line-height: 1; color: var(--accent-text); text-shadow: var(--glow, none); user-select: none; }
    .mascot[data-state='error'] { color: var(--danger); }
    .mascot[data-state='killed'] { color: var(--fg-muted); text-shadow: none; }
    .mascot__f { position: absolute; inset: 0; white-space: pre; }
    .mascot[data-moving='true'] .mascot__f { animation: mascot-a 1.2s steps(1) infinite; }
    .mascot[data-moving='true'] .mascot__f--b { animation-name: mascot-b; }
    /* Sin movimiento queda un solo fotograma: el B no se superpone al A. */
    :global(:root[data-motion='subtle']) .mascot__f, :global(:root[data-motion='none']) .mascot__f { animation: none; }
    :global(:root[data-motion='subtle']) .mascot__f--b, :global(:root[data-motion='none']) .mascot__f--b { display: none; }
    @keyframes mascot-a { 50% { opacity: 0; } }
    @keyframes mascot-b { 0% { opacity: 0; } 50% { opacity: 1; } }
  }
</style>
