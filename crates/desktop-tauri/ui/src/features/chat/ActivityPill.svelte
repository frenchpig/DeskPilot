<script lang="ts">
  import HandPalm from 'phosphor-svelte/lib/HandPalm';
  import { untrack } from 'svelte';
  import { clock } from '../panels/feed.svelte.ts';
  import { elapsedText, type Activity } from './activity.ts';

  interface Props { activity: Activity | null }
  let { activity }: Props = $props();

  /** Instante en que empezó la actividad vigente; se reinicia cuando cambia (otra herramienta, otro estado). */
  let startedAt = $state(Date.now());
  let key = '';

  $effect(() => {
    const next = activity?.key ?? '';
    if (next === key) return;
    key = next;
    untrack(() => { startedAt = Date.now(); });
  });

  /** El reloj de un segundo solo corre mientras hay actividad. */
  $effect(() => (activity ? clock.watch() : undefined));

  const elapsed = $derived(elapsedText(clock.now - startedAt));
  /** Lo que lee un lector de pantalla: solo cambia entre trabajando, esperando y terminado (no por herramienta ni por segundo). */
  const announce = $derived(activity === null ? 'El agente no está trabajando.' : activity.waiting ? `${activity.verb}.` : 'El agente está trabajando.');
</script>

<p class="sr-only" role="status">{announce}</p>
{#if activity}
  <div class="act" data-kind={activity.kind} data-waiting={activity.waiting} aria-hidden="true">
    {#if activity.waiting}<HandPalm size={16} weight="fill" class="act__icon" />{:else}<span class="tool__spin act__spin"></span>{/if}
    <span class="act__verb">{activity.verb}</span>
    {#if activity.object}<span class="act__object" title={activity.object}>{activity.object}</span>{/if}
    <span class="act__time num">{elapsed}</span>
  </div>
{/if}

<style>
  @layer components {
    /* Chip «Actividad» de la bandeja: lectura en línea de lo que hace el agente; cede ancho antes que los demás chips. */
    .act { flex: 0 1 20rem; display: flex; align-items: center; gap: var(--space-2); min-width: 0; margin: 0; padding: 2px var(--space-3); font-size: var(--fs-2); color: var(--accent-text); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .act[data-waiting='true'] { color: var(--warn); border-color: var(--warn); }
    .act__spin { width: 12px; height: 12px; flex: none; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: act-spin 0.9s linear infinite; }
    @keyframes act-spin { to { transform: rotate(360deg); } }
    .act__verb { flex: none; font-weight: 600; }
    .act__object { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); font-family: var(--font-mono); font-size: var(--fs-1); }
    .act__time { flex: none; margin-left: auto; font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
