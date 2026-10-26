<script lang="ts">
  import Mascot from '../shell/Mascot.svelte';
  import type { Activity } from './activity.ts';

  /**
   * Último «mensaje» del chat mientras el turno está en curso: la mascota de la piel con la pose de la herramienta y una
   * etiqueta corta (`ui/chat.rs`: «trabajando…»). Si la persona tiene que actuar, la mascota espera en lugar de trabajar.
   * El detalle (herramienta, cronómetro) está en la píldora de actividad; aquí no se repite para lectores de pantalla.
   */
  let { activity }: { activity: Activity } = $props();

  const mood = $derived(activity.waiting ? 'waiting' : 'running');
  const label = $derived(activity.waiting ? activity.verb : 'Trabajando…');
</script>

<div class="work" data-waiting={activity.waiting} aria-hidden="true">
  <Mascot {mood} pose={activity.pose} size="xs" />
  <span class="work__label">{label}</span>
</div>

<style>
  @layer components {
    .work { display: flex; align-items: center; gap: var(--space-3); min-width: 0; margin: 0 var(--space-5); padding: var(--space-1) 0; color: var(--fg-muted); font-size: var(--fs-2); }
    .work__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; }
    .work[data-waiting='true'] .work__label { color: var(--warn); }
  }
</style>
