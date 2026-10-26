<script lang="ts">
  import { onDestroy } from 'svelte';
  import Copy from 'phosphor-svelte/lib/Copy';
  import { highlightCode } from './highlight.ts';

  let { text, lang, closed = true }: { text: string; lang: string; closed?: boolean } = $props();

  /** Solo se resaltan bloques cerrados: mientras llegan por streaming se muestran planos. */
  const lines = $derived(closed ? highlightCode(text, lang) : text.split('\n').map((v) => [{ c: 'plain' as const, v }]));

  let status = $state<'idle' | 'copied' | 'failed'>('idle');
  let reset: ReturnType<typeof setTimeout> | undefined;

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      status = 'copied';
    } catch {
      status = 'failed';
    }
    clearTimeout(reset);
    reset = setTimeout(() => (status = 'idle'), 1400);
  }

  onDestroy(() => clearTimeout(reset));
</script>

<figure class="code">
  <figcaption class="code__bar">
    <span class="code__lang">{lang || 'texto'}</span>
    <button class="code__copy hv" type="button" onclick={copy}>
      <Copy size={14} weight="regular" aria-hidden="true" />
      <span>{status === 'copied' ? 'Copiado' : status === 'failed' ? 'No se pudo copiar' : 'Copiar código'}</span>
    </button>
  </figcaption>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <pre class="code__pre" tabindex="0"><code>{#each lines as line, i}<span class="code__line">{#each line as t}<span class="tk tk--{t.c}">{t.v}</span>{/each}{#if i < lines.length - 1}{'\n'}{/if}</span>{/each}</code></pre>
</figure>

<style>
  @layer components {
    .code { margin: var(--space-2) 0; background: var(--code-bg); border: 1px solid var(--line); border-radius: var(--btn-radius); overflow: hidden; }
    .code__bar { display: flex; justify-content: space-between; align-items: center; padding: 0 var(--space-2) 0 var(--space-3); min-height: 28px; font-size: var(--fs-1); color: var(--fg-muted); border-bottom: 1px solid var(--line); text-transform: var(--label-transform); }
    .code__copy { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; color: var(--fg-muted); border-radius: var(--chip-radius); }
    .code__copy:hover { color: var(--fg); }
    .code__pre { margin: 0; padding: var(--space-3); overflow-x: auto; font-size: var(--fs-2); line-height: 1.55; tab-size: 4; }
    .tk--kw { color: var(--accent-text); font-weight: 600; }
    .tk--str { color: var(--ok); }
    .tk--num { color: var(--info); }
    .tk--com { color: var(--fg-subtle); font-style: italic; }
    .tk--fn { color: var(--fg); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
    .tk--add { color: var(--ok); }
    .tk--del { color: var(--danger); }
  }
</style>
