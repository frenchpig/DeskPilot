<script lang="ts">
  import { onMount, tick, untrack, type Snippet } from 'svelte';
  import {
    Virtualizer, elementScroll, observeElementOffset, observeElementRect, type VirtualItem,
  } from '@tanstack/virtual-core';
  import ArrowDown from 'phosphor-svelte/lib/ArrowDown';
  import { isNearBottom, prependedCount, type RowKey } from './anchor.ts';

  interface Props {
    count: number;
    /** Alto estimado de una fila aún sin medir. */
    estimate?: number;
    /** Clave estable de la fila `i` (no su posición). */
    keyOf: (index: number) => RowKey;
    row: Snippet<[number]>;
    /** Si está activo, se ancla al fondo mientras el usuario no se haya alejado. */
    follow?: boolean;
    overscan?: number;
    label: string;
    /** Se llama al acercarse al principio (para cargar historia anterior sin saltos). */
    onreachtop?: () => void;
    /** Distancia al principio (px) que dispara `onreachtop`. */
    topThreshold?: number;
    /** Texto del botón «ir al final» que aparece al despegarse del fondo (p. ej. la acción en curso). */
    tailLabel?: string;
  }

  let { count, estimate = 96, keyOf, row, follow = true, overscan = 6, label, onreachtop, topThreshold = 600, tailLabel = 'Ir al final' }: Props = $props();

  const NEAR_BOTTOM_PX = 48;
  const USER_SCROLL_WINDOW_MS = 400;

  let scroller = $state<HTMLDivElement>();
  let items = $state.raw<VirtualItem[]>([]);
  let total = $state(0);
  let stuck = true;
  /** Reflejo reactivo de `stuck`: el botón «ir al final» aparece cuando la lectura se despega del fondo. */
  let atBottom = $state(true);
  /** Sin entrada del usuario aún: con `0`, los primeros milisegundos de la página contaban como «recién tocada» y un reajuste de alturas soltaba el seguimiento del final. */
  let lastUserInput = -Infinity;
  let frame = 0;
  let firstKey: RowKey | undefined;

  const virt = new Virtualizer<HTMLDivElement, HTMLElement>({
    count: 0,
    getScrollElement: () => scroller ?? null,
    estimateSize: () => estimate,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => refresh(),
  });

  /** Copia el estado del virtualizador a las señales y, si procede, ancla al fondo. */
  function refresh(): void {
    items = virt.getVirtualItems();
    total = virt.getTotalSize();
    if (follow && stuck && !frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
    }
  }

  /** Registra la altura real de la fila montada. */
  function measure(node: HTMLElement) {
    virt.measureElement(node);
    return { destroy: () => virt.measureElement(null) };
  }

  /** El virtualizador también mueve el scroll al medir filas; solo cuenta el que provoca el usuario. */
  function markUserInput(): void {
    lastUserInput = performance.now();
  }

  function onScroll(): void {
    if (!scroller) return;
    if (performance.now() - lastUserInput <= USER_SCROLL_WINDOW_MS) {
      stuck = isNearBottom(scroller.scrollHeight, scroller.scrollTop, scroller.clientHeight, NEAR_BOTTOM_PX);
      atBottom = stuck;
    }
    if (onreachtop && scroller.scrollTop < topThreshold) onreachtop();
  }

  /** Vuelve al final y retoma el seguimiento de lo nuevo. */
  function toBottom(): void {
    if (!scroller) return;
    stuck = true;
    atBottom = true;
    scroller.scrollTop = scroller.scrollHeight;
    scroller.focus({ preventScroll: true });
  }

  onMount(() => {
    const dispose = virt._didMount();
    virt._willUpdate();
    return () => {
      dispose();
      cancelAnimationFrame(frame);
    };
  });

  /**
   * Firma de las filas: total más primera y última clave. Cambia al pasar de la fila de streaming a la
   * entrada final o al reemplazar filas sin variar el total, casos en los que `count` solo no basta.
   */
  const signature = $derived(count === 0 ? '' : `${count}|${keyOf(0)}|${keyOf(count - 1)}`);

  $effect(() => {
    void signature;
    const n = count;
    const k = keyOf;
    untrack(() => {
      const shifted = prependedCount(firstKey, n, k);
      const before = virt.getTotalSize();
      // Una función nueva invalida las medidas memorizadas del virtualizador, que dependen de la identidad de `getItemKey`.
      virt.setOptions({ ...virt.options, count: n, getItemKey: (index) => k(index), overscan, estimateSize: () => estimate });
      virt._willUpdate();
      refresh();
      firstKey = n > 0 ? k(0) : undefined;
      if (shifted > 0 && !stuck) {
        // Historia nueva por arriba: se desplaza lo mismo que creció el contenido para que lo leído no salte.
        const grew = virt.getTotalSize() - before;
        void tick().then(() => {
          if (scroller) scroller.scrollTop += grew;
        });
      }
    });
  });
</script>

<div class="vwrap">
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="vlist"
  data-role="feed"
  bind:this={scroller}
  onscroll={onScroll}
  onwheel={markUserInput}
  ontouchmove={markUserInput}
  onpointerdown={markUserInput}
  onkeydown={markUserInput}
  role="log"
  aria-label={label}
  aria-live="off"
  tabindex="0"
  data-rows={items.length}
>
  <div class="vlist__inner" data-role="col" style:height="{total}px">
    {#each items as it (it.key)}
      <div class="vlist__row" data-index={it.index} style:transform="translateY({it.start}px)" use:measure>
        {@render row(it.index)}
      </div>
    {/each}
  </div>
</div>
{#if !atBottom && count > 0}
  <button class="btn btn--primary vlist__tail pop" data-role="jump" type="button" onclick={toBottom}><ArrowDown size={14} weight="bold" aria-hidden="true" /><span class="vlist__tail-text">{tailLabel}</span></button>
{/if}
</div>

<style>
  @layer components {
    .vwrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .vlist__tail { position: absolute; left: 50%; bottom: var(--space-3); z-index: var(--z-sticky); transform: translateX(-50%); max-width: calc(100% - var(--space-6)); box-shadow: 0 8px 24px -8px rgba(0, 0, 0, 0.6); }
    .vlist__tail-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .vlist { position: relative; flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; contain: strict; }
    .vlist__inner { position: relative; width: 100%; }
    .vlist__row { position: absolute; top: 0; left: 0; width: 100%; }
  }
</style>
