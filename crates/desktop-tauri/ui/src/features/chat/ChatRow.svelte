<script lang="ts">
  import WarningOctagon from 'phosphor-svelte/lib/WarningOctagon';
  import Markdown from '../../lib/md/Markdown.svelte';
  import { themeById } from '../../lib/theme/registry.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { itemKind, type ChatItem } from '../../lib/types.ts';
  import ToolRow from './ToolRow.svelte';

  /** Una fila del chat. `streaming` sustituye al item por el texto parcial del servicio. */
  let { item, streaming }: { item?: ChatItem; streaming?: string } = $props();

  const voice = $derived(themeById(prefs.skin).voice);
  const kind = $derived(streaming !== undefined ? 'Assistant' : itemKind(item as ChatItem));
</script>

<div class="row" data-kind={kind}>
  {#if streaming !== undefined}
    <article class="msg msg--assistant" aria-label="Respuesta en curso">
      <header class="msg__head"><span class="msg__who">{voice.assistant}</span><span class="chip" data-tone="accent">{voice.live}</span></header>
      <Markdown source={streaming} caret />
    </article>
  {:else if item && 'User' in item}
    <article class="msg msg--user">
      <header class="msg__head"><span class="msg__who">{voice.user} Tú</span></header>
      <p class="msg__text">{item.User}</p>
    </article>
  {:else if item && 'Assistant' in item}
    <article class="msg msg--assistant">
      <header class="msg__head"><span class="msg__who">{voice.assistant}</span></header>
      <Markdown source={item.Assistant} />
    </article>
  {:else if item && 'Tool' in item}
    <ToolRow name={item.Tool.name} label={item.Tool.label} kind={item.Tool.kind} status={item.Tool.status} detail={item.Tool.detail} />
  {:else if item && 'Note' in item}
    <p class="note"><span>{item.Note}</span></p>
  {:else if item && 'Error' in item}
    <div class="err"><WarningOctagon size={18} weight="fill" aria-hidden="true" /><p>{item.Error}</p></div>
  {/if}
</div>

<style>
  @layer components {
    .row { padding: 6px 0; }
    .row[data-kind='User'], .row[data-kind='Assistant'] { padding: var(--space-3) 0; }
    .msg { margin: 0 var(--space-5); }
    .msg__head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 4px; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .msg--assistant .msg__who { color: var(--accent-text); }
    .msg__text { white-space: pre-wrap; line-height: 1.6; max-width: 78ch; }
    .msg--user { padding: var(--space-2) var(--space-3); background: var(--bubble-user-bg); border: var(--bubble-user-border); border-radius: var(--pane-radius); width: fit-content; max-width: min(78ch, 100%); }
    .note { margin: 0 var(--space-5); display: flex; align-items: center; gap: var(--space-3); font-size: var(--fs-1); color: var(--fg-subtle); }
    .note::before, .note::after { content: ''; flex: 1; height: 1px; background: var(--line); }
    .err { margin: 0 var(--space-5); display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); color: var(--danger); background: var(--tool-bg); border: 1px solid currentColor; border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .err :global(svg) { flex: none; margin-top: 1px; }
  }
</style>
