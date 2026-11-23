<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    /** Tono de la franja: `warn` pide acción, `good` informa un cierre, `muted` es una pausa. */
    tone?: 'warn' | 'good' | 'muted' | 'bad';
    label: string;
    /** Avisos visibles bajo el texto: por qué un botón no está disponible o qué pasará al confirmar. */
    notes?: string[];
    /** `id` del párrafo de avisos, para enlazarlo con `aria-describedby`. */
    notesId?: string;
    icon?: Snippet;
    children: Snippet;
    actions?: Snippet;
  }
  let { tone = 'warn', label, notes = [], notesId, icon, children, actions }: Props = $props();
</script>

<section class="band pop" data-role="band" data-tone={tone} aria-label={label}>
  {#if icon}<span class="band__icon">{@render icon()}</span>{/if}
  <div class="band__text">
    {@render children()}
    {#if notes.length > 0}<p class="band__why" id={notesId}>{notes.join(' · ')}</p>{/if}
  </div>
  {#if actions}<div class="band__actions">{@render actions()}</div>{/if}
</section>

<style>
  @layer components {
    .band {
      --band: var(--warn);
      display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; padding: var(--space-3) var(--space-4);
      background: color-mix(in srgb, var(--band) 10%, var(--surface-2)); border: 1px solid color-mix(in srgb, var(--band) 38%, var(--line));
      border-radius: var(--pane-radius);
    }
    .band[data-tone='good'] { --band: var(--ok); }
    .band[data-tone='bad'] { --band: var(--danger); }
    .band[data-tone='muted'] { --band: var(--fg-muted); }
    .band__icon { display: inline-grid; place-items: center; width: 28px; height: 28px; flex: none; color: var(--band); border: 1px solid color-mix(in srgb, var(--band) 50%, transparent); border-radius: var(--status-radius, 50%); }
    .band__text { flex: 1 1 280px; min-width: 0; display: grid; gap: 2px; font-size: var(--fs-2); line-height: var(--lh-body); }
    .band__text :global(strong) { font-size: var(--fs-3); color: var(--fg); }
    .band__text :global(.band__detail) { color: var(--fg-muted); overflow-wrap: anywhere; }
    .band__why { font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .band__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  }
</style>
