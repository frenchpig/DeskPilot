<script lang="ts">
  import Self from './Markdown.svelte';
  import CodeBlock from './CodeBlock.svelte';
  import Inline from './Inline.svelte';
  import { inlineText, outline, slugify, type Block } from './ast.ts';
  import { renderMarkdown, toBlocks } from './provider.ts';

  interface Props {
    /** AST ya convertido (contrato `ast.ts`). Tiene prioridad sobre `source`. */
    blocks?: Block[];
    /** Texto Markdown; se convierte con el proveedor activo. */
    source?: string;
    /** Cursor de escritura al final del último párrafo (streaming). */
    caret?: boolean;
    /** Pone `id` a los encabezados para enlazar desde un índice. */
    anchors?: boolean;
    /** Vocabulario del revamp (`data-role`) que el contenedor propaga, p. ej. `msg-body` dentro de un mensaje. */
    'data-role'?: string;
  }

  let { blocks, source = '', caret = false, anchors = false, 'data-role': role }: Props = $props();

  /** Respuesta del núcleo ligada a la fuente que la produjo. */
  let remote = $state.raw<{ source: string; blocks: Block[] | null } | null>(null);
  const nodes = $derived(blocks ?? (remote?.source === source ? remote.blocks : null) ?? toBlocks(source));

  /** Durante el streaming el texto cambia a 20 Hz: no se envía al núcleo hasta que el mensaje termina. */
  $effect(() => {
    const text = source;
    if (blocks || caret || !text) {
      remote = null;
      return;
    }
    let live = true;
    void renderMarkdown(text).then((result) => {
      if (live) remote = { source: text, blocks: result };
    });
    return () => {
      live = false;
    };
  });
  const lastIndex = $derived(nodes.length - 1);
  const ids = $derived(anchors ? outline(nodes).map((h) => h.id) : []);

  /** `id` del encabezado número `n` entre los de este nivel de documento. */
  function headingId(index: number): string | undefined {
    if (!anchors) return undefined;
    const n = nodes.slice(0, index + 1).filter((b) => b.t === 'h').length - 1;
    return ids[n] ?? slugify(inlineText((nodes[index] as Extract<Block, { t: 'h' }>).c));
  }
</script>

<div class="md" data-role={role}>
  {#each nodes as b, i}
    {#if b.t === 'p'}
      <p><Inline nodes={b.c} />{#if caret && i === lastIndex}<span class="caret" aria-hidden="true"></span>{/if}</p>
    {:else if b.t === 'h'}
      <svelte:element this={`h${Math.min(b.level + 2, 6)}`} class="md__h" id={headingId(i)}><Inline nodes={b.c} /></svelte:element>
    {:else if b.t === 'code'}
      <CodeBlock text={b.text} lang={b.lang} closed={b.closed ?? true} live={caret && i === lastIndex} />
    {:else if b.t === 'list'}
      <svelte:element this={b.ordered ? 'ol' : 'ul'} class="md__list" class:md__list--ol={b.ordered} start={b.ordered ? b.start : undefined}>
        {#each b.items as item}
          <li class:md__task={item.task !== undefined}>
            {#if item.task !== undefined}<input type="checkbox" checked={item.task} disabled aria-label={item.task ? 'Hecho' : 'Pendiente'} />{/if}
            <Inline nodes={item.c} />
            {#if item.sub}<Self blocks={item.sub} />{/if}
          </li>
        {/each}
      </svelte:element>
    {:else if b.t === 'table'}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="md__table-wrap" role="region" aria-label="Tabla" tabindex="0">
        <table class="md__table">
          <thead><tr>{#each b.head as h, c}<th style:text-align={b.align[c]}><Inline nodes={h} /></th>{/each}</tr></thead>
          <tbody>
            {#each b.rows as r}<tr>{#each r as cell, c}<td style:text-align={b.align[c]}><Inline nodes={cell} /></td>{/each}</tr>{/each}
          </tbody>
        </table>
      </div>
    {:else if b.t === 'quote'}
      <blockquote class="md__quote"><Self blocks={b.c} /></blockquote>
    {:else}
      <hr class="md__hr" />
    {/if}
  {/each}
  {#if caret && (lastIndex < 0 || nodes[lastIndex].t !== 'p')}<span class="caret" aria-hidden="true"></span>{/if}
</div>

<style>
  @layer components {
    .md { max-width: 78ch; }
    .md > :global(* + *) { margin-top: var(--space-2); }
    .md p { line-height: 1.6; }
    .md__h { font-size: var(--fs-3); margin-top: var(--space-4); scroll-margin-top: var(--space-4); }
    .md__list { padding-left: 1.4em; list-style: disc; }
    .md__list--ol { list-style: decimal; }
    .md__list li + li { margin-top: 2px; }
    .md__list li::marker { color: var(--accent-text); }
    .md__task { list-style: none; margin-left: -1.2em; }
    .md__task input { margin-right: 6px; accent-color: var(--accent); }
    .md__table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .md__table { width: 100%; font-size: var(--fs-2); }
    .md__table th { padding: 6px var(--space-3); font-weight: 600; color: var(--fg-muted); background: var(--surface-2); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .md__table td { padding: 6px var(--space-3); border-top: 1px solid var(--line); }
    .md__table td, .md__table th { vertical-align: top; }
    .md__quote { padding-left: var(--space-3); color: var(--fg-muted); border-left: 1px solid var(--line-strong); }
    .md__hr { border: 0; border-top: 1px solid var(--line); }
  }
</style>
