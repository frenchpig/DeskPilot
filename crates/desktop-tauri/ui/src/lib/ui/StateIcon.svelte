<script lang="ts">
  import type { Component } from 'svelte';
  import ArrowRight from 'phosphor-svelte/lib/ArrowRight';
  import Check from 'phosphor-svelte/lib/Check';
  import ChatText from 'phosphor-svelte/lib/ChatText';
  import Circle from 'phosphor-svelte/lib/Circle';
  import CircleDashed from 'phosphor-svelte/lib/CircleDashed';
  import Diamond from 'phosphor-svelte/lib/Diamond';
  import HandPalm from 'phosphor-svelte/lib/HandPalm';
  import Pause from 'phosphor-svelte/lib/Pause';
  import Play from 'phosphor-svelte/lib/Play';
  import Prohibit from 'phosphor-svelte/lib/Prohibit';
  import Question from 'phosphor-svelte/lib/Question';
  import Terminal from 'phosphor-svelte/lib/Terminal';
  import Warning from 'phosphor-svelte/lib/Warning';
  import X from 'phosphor-svelte/lib/X';

  interface Props {
    /** Clave del icono: los símbolos de estado de `derive.ts` (○ ▶ ? ⚠ ✔ ✖ ⊘ ◌ ⏸ ◇ » · ✋ →). */
    glyph: string;
    size?: number;
  }
  let { glyph, size = 14 }: Props = $props();

  /** Un solo trazo y peso para todo el vocabulario de estados; la forma distingue el estado además del color. */
  const ICONS: Record<string, Component<{ size?: number; weight?: 'bold' | 'fill' | 'regular'; 'aria-hidden'?: 'true' }>> = {
    '○': Circle, '▶': Play, '?': Question, '⚠': Warning, '✔': Check, '✖': X, '⊘': Prohibit, '◌': CircleDashed,
    '⏸': Pause, '◇': Diamond, '»': ChatText, '·': Terminal, '✋': HandPalm, '→': ArrowRight,
  };
  const Icon = $derived(ICONS[glyph]);
  const weight = $derived(glyph === '▶' || glyph === '⚠' ? 'fill' : 'bold');
</script>

{#if Icon}<Icon {size} {weight} aria-hidden="true" />{/if}
