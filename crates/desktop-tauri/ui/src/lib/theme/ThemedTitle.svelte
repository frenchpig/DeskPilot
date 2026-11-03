<!--
  Título de panel con la voz de la piel activa: usa `voice.titles[titleKey]` si la piel lo renombra y, con
  `voice.decor === 'ransom'`, parte el texto en letras recortadas (`.rn .rn-{i % 6}`) que la piel estiliza.
  Las letras van `aria-hidden`; el texto completo queda en `sr-only` para los lectores de pantalla.
-->
<script lang="ts">
  import { prefs } from '../stores/prefs.svelte.ts';
  import { themeById } from './registry.ts';
  import type { ThemeManifest } from './types.ts';

  type TitleKey = keyof NonNullable<ThemeManifest['voice']['titles']>;

  interface Props {
    /** Texto por defecto cuando la piel no define uno propio. */
    text: string;
    /** Clave del título que la piel puede renombrar. */
    titleKey?: TitleKey;
  }
  let { text, titleKey }: Props = $props();

  const voice = $derived(themeById(prefs.skin).voice);
  const label = $derived((titleKey ? voice.titles?.[titleKey] : undefined) ?? text);
  const ransom = $derived(voice.decor === 'ransom');
  /** Un elemento por carácter; los espacios conservan su índice pero no llevan recorte. */
  const letters = $derived(Array.from(label, (char, i) => ({ char, i, blank: char.trim() === '' })));
</script>

{#if ransom}
  <span class="sr-only">{label}</span>
  <span class="rn-word" aria-hidden="true">{#each letters as l (l.i)}{#if l.blank}{l.char}{:else}<span class="rn rn-{l.i % 6}" aria-hidden="true">{l.char}</span>{/if}{/each}</span>
{:else}{label}{/if}

<style>
  @layer components {
    :global(.rn) { display: inline-block; }
  }
</style>
