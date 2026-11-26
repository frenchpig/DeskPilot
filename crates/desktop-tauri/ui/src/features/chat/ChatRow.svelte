<script lang="ts">
  import Copy from 'phosphor-svelte/lib/Copy';
  import WarningOctagon from 'phosphor-svelte/lib/WarningOctagon';
  import Markdown from '../../lib/md/Markdown.svelte';
  import { sound } from '../../lib/sound/engine.ts';
  import { palette } from '../../lib/stores/index.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { itemKind, type ChatItem } from '../../lib/types.ts';
  import Mascot from '../shell/Mascot.svelte';
  import { entryText } from './search.svelte.ts';
  import ThinkingRow from './ThinkingRow.svelte';
  import ToolRow from './ToolRow.svelte';

  interface Props {
    item?: ChatItem;
    /** Sustituye al item por el texto parcial de la respuesta en curso. */
    streaming?: string;
    sequence?: number;
    /** Es la coincidencia vigente de la búsqueda. */
    matched?: boolean;
    selecting?: boolean;
    selected?: boolean;
    ontoggle?: (sequence: number) => void;
  }
  let { item, streaming, sequence, matched = false, selecting = false, selected = false, ontoggle }: Props = $props();

  const voice = $derived(activeVoice());
  const kind = $derived(streaming !== undefined ? 'Assistant' : itemKind(item as ChatItem));
  const copyable = $derived(streaming === undefined && (kind === 'User' || kind === 'Assistant'));

  /** Copia el texto original del mensaje (Markdown sin renderizar). */
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(entryText(item as ChatItem));
      sound.play('send');
      palette.say('Mensaje copiado.');
    } catch {
      palette.say('No se pudo copiar al portapapeles.');
    }
  }
</script>

<div class="row" data-kind={kind} data-matched={matched} data-seq={sequence} data-selected={selected}>
  {#if selecting && sequence !== undefined}
    <label class="row__pick" data-role="sel-box"><input type="checkbox" checked={selected} onchange={() => ontoggle?.(sequence)} aria-label="Seleccionar este mensaje" /></label>
  {/if}
  {#if streaming !== undefined}
    <article class="msg msg--assistant" data-role="msg-agent" aria-label="Respuesta en curso">
      <header class="msg__head">
        <Mascot mood="running" pose="edit" size="xs" />
        <span class="msg__who" data-role="who">{voice.assistant}</span>
        <span class="chip" data-role="streaming" data-tone="accent">{voice.live}</span>
      </header>
      <Markdown data-role="msg-body" source={streaming} caret />
    </article>
  {:else if item && 'User' in item}
    <article class="msg msg--user" data-role="msg-user">
      <header class="msg__head"><span class="msg__who" data-role="who">{voice.user} Tú</span></header>
      <p class="msg__text" data-role="msg-body">{item.User}</p>
    </article>
  {:else if item && 'Assistant' in item}
    <article class="msg msg--assistant" data-role="msg-agent">
      <header class="msg__head">
        <Mascot mood="ok" pose="ready" size="xs" />
        <span class="msg__who" data-role="who">{voice.assistant}</span>
      </header>
      <Markdown data-role="msg-body" source={item.Assistant} />
    </article>
  {:else if item && 'Tool' in item}
    <ToolRow id={item.Tool.id} name={item.Tool.name} label={item.Tool.label} kind={item.Tool.kind} status={item.Tool.status} detail={item.Tool.detail} />
  {:else if item && 'Thinking' in item}
    <ThinkingRow text={item.Thinking} {sequence} />
  {:else if item && 'Note' in item}
    <p class="note" data-role="note"><span>{item.Note}</span></p>
  {:else if item && 'Error' in item}
    <div class="err" role="group" aria-label="Error"><WarningOctagon size={18} weight="fill" aria-hidden="true" /><p>{item.Error}</p></div>
  {/if}
  {#if copyable}
    <button class="btn btn--icon row__copy" type="button" aria-label="Copiar el mensaje" title="Copiar el mensaje" onclick={() => void copy()}><Copy size={13} aria-hidden="true" /></button>
  {/if}
</div>

<style>
  @layer components {
    .row { position: relative; padding: 6px 0; }
    .row[data-kind='User'], .row[data-kind='Assistant'] { padding: var(--space-3) 0; }
    .row[data-matched='true'] { outline: 2px solid var(--focus); outline-offset: -2px; background: var(--accent-soft); }
    .row[data-selected='true'] { background: var(--accent-soft); }
    .row__pick { position: absolute; left: var(--space-2); top: var(--space-3); display: inline-flex; z-index: 1; }
    .row__pick input { accent-color: var(--accent); color-scheme: inherit; }
    .row__copy { position: absolute; right: var(--space-4); top: var(--space-2); width: 24px; height: 24px; border-color: transparent; background: var(--surface-1); box-shadow: none; color: var(--fg-muted); opacity: 0; }
    .row:hover .row__copy, .row__copy:focus-visible { opacity: 1; }
    .msg { margin: 0 var(--space-5); }
    .msg__head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: 4px; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .msg__head :global(svg), .msg__head :global(.ca-cq) { flex: none; }
    .msg--assistant .msg__who { color: var(--accent-text); }
    .msg--assistant {
      padding: var(--space-3) var(--space-4);
      background: var(--surface-2);
      border: 1px solid var(--line);
      border-left-color: var(--accent);
      border-radius: var(--pane-radius);
      max-width: min(78ch, 100%);
      font-size: var(--fs-3);
      line-height: 1.55;
    }
    .msg--assistant :global(.md) { font-size: inherit; }
    .msg__text { white-space: pre-wrap; line-height: 1.6; max-width: 78ch; }
    .msg--user { padding: var(--space-2) var(--space-3); background: var(--bubble-user-bg); border: var(--bubble-user-border); border-radius: var(--pane-radius); width: fit-content; max-width: min(78ch, 100%); }
    .note { margin: 0 var(--space-5); display: flex; align-items: center; gap: var(--space-3); font-size: var(--fs-1); color: var(--fg-subtle); }
    .note::before, .note::after { content: ''; flex: 1; height: 1px; background: var(--line); }
    .err { margin: 0 var(--space-5); display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3); color: var(--danger); background: var(--tool-bg); border: 1px solid currentColor; border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .err :global(svg) { flex: none; margin-top: 1px; }
    :global(::highlight(chat-search)) { background: var(--warn); color: var(--bg); }
  }
</style>
