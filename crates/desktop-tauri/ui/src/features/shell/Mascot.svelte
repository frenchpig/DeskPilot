<script lang="ts">
  /** Terminal VT100 del tema ámbar (`mascot.rs::TERMINAL`), dos fotogramas con `steps`. */
  let { working }: { working: boolean } = $props();

  const TOP = ' ┌───┐ ';
  const BASE = ' └┬─┬┘ ';
  const frames = $derived(working ? [' │>_ │ ', ' │>█ │ '] : [' │OK │ ', ' │_  │ ']);
</script>

<pre class="mascot" aria-hidden="true"><span class="mascot__f">{TOP}{'\n'}{frames[0]}{'\n'}{BASE}</span><span class="mascot__f mascot__f--b">{TOP}{'\n'}{frames[1]}{'\n'}{BASE}</span></pre>

<style>
  @layer components {
    .mascot { position: relative; display: inline-block; width: 7ch; height: 3lh; margin: 0; font-size: var(--fs-2); line-height: 1; color: var(--accent-text); text-shadow: var(--glow, none); user-select: none; }
    .mascot__f { position: absolute; inset: 0; white-space: pre; animation: mascot-a 1.2s steps(1) infinite; }
    .mascot__f--b { animation-name: mascot-b; }
    :global(:root[data-motion='subtle']) .mascot__f, :global(:root[data-motion='subtle']) .mascot__f--b { animation: none; }
    :global(:root[data-motion='subtle']) .mascot__f--b { display: none; }
    @keyframes mascot-a { 50% { opacity: 0; } }
    @keyframes mascot-b { 0% { opacity: 0; } 50% { opacity: 1; } }
  }
</style>
