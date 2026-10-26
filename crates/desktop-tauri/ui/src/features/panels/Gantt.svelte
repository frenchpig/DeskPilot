<script lang="ts">
  import { elapsed, type GanttRow } from './calc.ts';

  interface Props {
    rows: GanttRow[];
    /** Duración que cubre el eje. */
    totalMs: number;
    /** `false`: no se conoce cuándo empezó cada uno y las barras comparan duraciones desde cero. */
    placed?: boolean;
    /** Columna de nombres más estrecha (caja del panel lateral). */
    compact?: boolean;
    /** Descripción accesible del diagrama. */
    label: string;
  }
  let { rows, totalMs, placed = true, compact = false, label }: Props = $props();

  const STATUS: Record<string, string> = { running: 'trabajando', completed: 'completado', failed: 'falló', errored: 'falló', notFound: 'no disponible', killed: 'detenido', stopped: 'detenido', interrupted: 'interrumpido', shutdown: 'detenido' };
</script>

<div class="gantt" data-compact={compact} role="group" aria-label={label}>
  <ul class="gantt__rows">
    {#each rows as row (row.id || row.label)}
      <li class="gantt__row" data-status={row.running ? 'running' : row.status}>
        <span class="gantt__name" title={row.label}>{row.label}</span>
        <span class="gantt__track" aria-hidden="true">
          <span class="gantt__bar" style:--s={row.start} style:--w={Math.max(0.02, row.end - row.start)}></span>
        </span>
        <span class="gantt__time num">{elapsed(row.durationMs / 1000)}<span class="sr-only">, {STATUS[row.status] ?? row.status}</span></span>
      </li>
    {/each}
  </ul>
  <p class="gantt__axis num" aria-hidden="true"><span>0</span><span>{placed ? '' : 'duraciones · '}{elapsed(totalMs / 1000)}</span></p>
</div>

<style>
  @layer components {
    .gantt { --gantt-name: 18ch; display: grid; gap: 2px; min-width: 0; }
    .gantt__rows { display: grid; gap: 3px; }
    .gantt__row { display: grid; grid-template-columns: var(--gantt-name, 9ch) minmax(0, 1fr) auto; align-items: center; gap: var(--space-2); font-size: var(--fs-1); }
    .gantt[data-compact='true'] { --gantt-name: 11ch; }
    .gantt__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); }
    .gantt__track { position: relative; height: 8px; background: var(--gauge-track, var(--surface-3)); border-radius: var(--gauge-bar-radius, 99px); overflow: hidden; }
    /* La barra ocupa su tramo con transform (escala y desplazamiento), sin tocar el layout. */
    .gantt__bar { position: absolute; inset: 0; background: var(--fg-muted); border-radius: inherit; transform-origin: 0 50%; transform: translateX(calc(var(--s) * 100cqw)) scaleX(var(--w)); }
    .gantt__track { container-type: inline-size; }
    .gantt__row[data-status='running'] .gantt__bar { background: var(--accent); }
    .gantt__row[data-status='running'] .gantt__name { color: var(--accent-text); }
    .gantt__row:is([data-status='failed'], [data-status='errored'], [data-status='notFound']) .gantt__bar { background: var(--danger); }
    .gantt__row:is([data-status='killed'], [data-status='stopped'], [data-status='interrupted'], [data-status='shutdown']) .gantt__bar { background: var(--warn); }
    .gantt__time { color: var(--fg-subtle); text-align: right; min-width: 4ch; }
    .gantt__axis { display: flex; justify-content: space-between; padding-left: calc(var(--gantt-name, 9ch) + var(--space-2)); font-size: 11px; color: var(--fg-subtle); }
  }
</style>
