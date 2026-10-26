<script lang="ts">
  import { app } from '../../lib/app.svelte.ts';
  import { prefs } from '../../lib/theme/prefs.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';

  const theme = $derived(themeById(prefs.skin));
  const usage = $derived(app.snapshot.panels.usage);
  const ctxPct = $derived(Math.round((usage.context.used / usage.context.window) * 100));
  const MOTION_LABEL = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' } as const;
</script>

<footer class="sbar" aria-label="Barra de estado">
  <span class="sbar__item">{app.snapshot.summary.cwd}</span>
  <span class="sbar__item sbar__grow">Contexto <span class="num">{ctxPct}%</span></span>
  <span class="sbar__item">{theme.name}</span>
  <span class="sbar__item">{MOTION_LABEL[prefs.effective]}</span>
</footer>

<style>
  @layer components {
    .sbar { grid-area: status; display: flex; align-items: center; gap: var(--space-4); min-height: var(--status-h); padding: 0 var(--space-4); font-size: var(--fs-1); color: var(--fg-muted); background: var(--status-bg, transparent); border: var(--status-border, 0); border-radius: var(--status-radius-box, 0); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .sbar__item { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sbar__grow { flex: 1; }
  }
</style>
