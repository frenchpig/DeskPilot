<script lang="ts">
  import { asciiFrames, asciiMini } from './mascot-ascii.ts';
  import type { FigureProps } from './mascot.ts';

  /**
   * Mascota ASCII de CRT y TUI: terminal, robot, búho o casete. Los fotogramas de `mascot.rs` se apilan y alternan con
   * `steps()` y opacity. El tamaño `xs` es la versión de una línea. Sin movimiento queda solo el primero.
   */
  let { kind = 'terminal', mood, pose = null, size = 'md' }: FigureProps = $props();

  const art = $derived(kind === 'robot' || kind === 'owl' || kind === 'cassette' ? kind : 'terminal');
  const mini = $derived(size === 'xs');
  const frames = $derived(mini ? asciiMini(art, mood, pose !== null) : asciiFrames(art, mood, pose));
  const count = $derived(frames.length);
  /** Ancho en celdas del fotograma más ancho (el de una línea ocupa lo justo). */
  const cols = $derived(Math.max(...frames.map((f) => Math.max(...f.split('\n').map((l) => l.length)))));
</script>

<span class="mascot" class:mascot--mini={mini} data-kind={art} data-state={mood} data-pose={pose} data-moving={count > 1} data-n={count} style:--n={count} style:--w={cols} aria-hidden="true">
  {#each frames as f, i (i)}<span class="mascot__f" style:--i={i}>{f}</span>{/each}
</span>

<style>
  @layer components {
    .mascot { --slice: 0.5s; position: relative; display: inline-block; width: calc(var(--w) * 1ch); height: 3lh; margin: 0; font-family: var(--font-mono); font-size: var(--fs-2); line-height: 1; white-space: pre; color: var(--accent-text); text-shadow: var(--glow, none); vertical-align: top; user-select: none; }
    .mascot--mini { height: 1lh; vertical-align: text-bottom; }
    .mascot[data-state='waiting'] { color: var(--warn); }
    .mascot[data-state='error'] { color: var(--danger); }
    .mascot[data-state='killed'] { color: var(--fg-muted); text-shadow: none; }
    /* Sin animación (movimiento reducido, pausa o captura) solo se ve el primer fotograma: los demás no se superponen. */
    .mascot__f { position: absolute; inset: 0; }
    .mascot__f:not(:first-child) { opacity: 0; }

    /* Cada fotograma está visible una porción del ciclo; el retraso negativo reparte los turnos sin superponerlos. */
    :global(:root[data-motion='full']) .mascot[data-moving='true'] .mascot__f { animation: mascot-2 calc(var(--n) * var(--slice)) steps(1) infinite; animation-delay: calc((var(--i) - var(--n)) * var(--slice)); }
    :global(:root[data-motion='full']) .mascot[data-n='4'] .mascot__f { animation-name: mascot-4; }
    :global(:root[data-motion='full']) .mascot[data-n='8'] .mascot__f { animation-name: mascot-8; }
    @keyframes mascot-2 { 0% { opacity: 1; } 50% { opacity: 0; } 100% { opacity: 0; } }
    @keyframes mascot-4 { 0% { opacity: 1; } 25% { opacity: 0; } 100% { opacity: 0; } }
    @keyframes mascot-8 { 0% { opacity: 1; } 12.5% { opacity: 0; } 100% { opacity: 0; } }

    /* Sin movimiento queda un solo fotograma: los demás no se superponen al primero. */
    :global(:root:not([data-motion='full'])) .mascot__f:not(:first-child) { display: none; }
  }
</style>
