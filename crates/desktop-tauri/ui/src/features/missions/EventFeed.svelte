<script lang="ts">
  import { ago, FEED_LIMIT, feedOf } from './derive.ts';
  import type { LiveTool, Mission } from './model.ts';
  import StateIcon from '../../lib/ui/StateIcon.svelte';

  interface Props {
    mission: Mission;
    live: Record<string, LiveTool[]>;
    tools: boolean;
    now: number;
    ontools: (on: boolean) => void;
  }
  let { mission, live, tools, now, ontools }: Props = $props();

  const items = $derived(feedOf(mission, tools, live));
</script>

<div class="feed">
  <div class="feed__bar">
    <label class="feed__toggle"><input type="checkbox" checked={tools} onchange={(e) => ontools(e.currentTarget.checked)} />Mostrar herramientas</label>
  </div>
  {#if items.length === 0}
    <p class="feed__empty">Sin eventos todavía.</p>
  {:else}
    <ol class="feed__list" aria-label="Eventos de la misión">
      {#each items as item (item.key)}
        <li class="ev" data-tone={item.tone}>
          <span class="ev__time num">{ago(now, item.at)}</span>
          <span class="ev__icon"><StateIcon glyph={item.glyph} size={12} /></span>
          <span class="ev__body">
            {#if item.who}<span class="ev__who">{item.who}</span>{/if}
            <span class="ev__text">{item.text}</span>
          </span>
        </li>
      {/each}
    </ol>
    {#if items.length >= FEED_LIMIT}<p class="feed__cap">Se muestran los {FEED_LIMIT} eventos más recientes.</p>{/if}
  {/if}
</div>

<style>
  @layer components {
    .feed { display: grid; gap: var(--space-2); min-height: 0; }
    .feed__bar { display: flex; justify-content: flex-end; }
    .feed__toggle { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-1); color: var(--fg-muted); cursor: pointer; }
    .feed__empty, .feed__cap { font-size: var(--fs-2); color: var(--fg-muted); }
    .feed__list { display: grid; gap: 2px; }
    .ev { display: grid; grid-template-columns: 3.2em 14px minmax(0, 1fr); align-items: baseline; gap: var(--space-2); padding: 3px 0; font-size: var(--fs-2); line-height: 1.4; }
    .ev__time { color: var(--fg-subtle); font-size: var(--fs-1); text-align: right; }
    .ev__icon { display: inline-grid; place-items: center; color: var(--fg-muted); align-self: center; }
    .ev[data-tone='good'] .ev__icon { color: var(--ok); }
    .ev[data-tone='busy'] .ev__icon { color: var(--accent-text); }
    .ev[data-tone='warn'] .ev__icon { color: var(--warn); }
    .ev[data-tone='bad'] .ev__icon { color: var(--danger); }
    .ev[data-tone='info'] .ev__icon { color: var(--info); }
    .ev__who { margin-right: var(--space-2); color: var(--fg-muted); font-size: var(--fs-1); }
    .ev__text { overflow-wrap: anywhere; }
    .ev[data-tone='muted'] .ev__text { color: var(--fg-muted); }
  }
</style>
