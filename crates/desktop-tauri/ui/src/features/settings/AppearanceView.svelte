<script lang="ts">
  import Play from 'phosphor-svelte/lib/Play';
  import { MOTION_LEVELS, type MotionLevel } from '../../lib/motion/engine.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { THEMES } from '../../lib/theme/registry.ts';

  const MOTION_COPY: Record<MotionLevel, { name: string; text: string }> = {
    full: { name: 'Completo', text: 'Transiciones de vista, muelles y efectos ambientales de la piel.' },
    subtle: { name: 'Sutil', text: 'Solo fundidos cortos. Sin rebotes ni efectos ambientales.' },
    none: { name: 'Ninguno', text: 'Todo cambia al instante. Los cursores quedan fijos.' },
  };

  let replay = $state(0);
</script>

<div class="appearance">
  <h2 class="appearance__title">Apariencia</h2>

  <fieldset class="group">
    <legend class="group__legend">Piel</legend>
    <div class="skins">
      {#each THEMES as t}
        <label class="skin hv" data-skin-option={t.id}>
          <input class="sr-only" type="radio" name="skin" value={t.id} checked={prefs.skin === t.id} onchange={() => prefs.setSkin(t.id as typeof prefs.skin)} />
          <span class="skin__swatch" aria-hidden="true">
            {#each t.swatch as c}<span style:background={c}></span>{/each}
          </span>
          <span class="skin__text">
            <span class="skin__name">{t.name}</span>
            <span class="skin__tag">{t.tagline}</span>
          </span>
          {#if prefs.skin === t.id}<span class="chip" data-tone="accent">Activa</span>{/if}
        </label>
      {/each}
    </div>
  </fieldset>

  <fieldset class="group">
    <legend class="group__legend">Movimiento</legend>
    <div class="motions">
      {#each MOTION_LEVELS as level}
        <label class="motion hv">
          <input class="sr-only" type="radio" name="motion" value={level} checked={prefs.motion === level} onchange={() => prefs.setMotion(level)} />
          <span class="motion__name">{MOTION_COPY[level].name}{#if prefs.motion === level} <span class="chip" data-tone="accent">Activo</span>{/if}</span>
          <span class="motion__text">{MOTION_COPY[level].text}</span>
        </label>
      {/each}
    </div>
    <p class="group__note" aria-live="polite">
      Nivel efectivo: <strong>{MOTION_COPY[prefs.effective].name}</strong>
      {#if prefs.reducedMotion}porque el sistema pide reducir el movimiento.{/if}
    </p>
    <div class="try">
      <button class="btn" type="button" disabled={prefs.effective === 'none'} onclick={() => replay++}><Play size={14} weight="fill" aria-hidden="true" />Probar movimiento</button>
      <div class="try__stage">
        {#key replay}<div class="try__box pop" aria-hidden="true"></div>{/key}
        <span class="try__label">{prefs.effective === 'none' ? 'Sin movimiento: no hay nada que probar.' : 'Vista previa de la entrada de tarjetas'}</span>
      </div>
    </div>
  </fieldset>
</div>

<style>
  @layer components {
    .appearance { flex: 1; min-height: 0; overflow: auto; padding: var(--space-5); display: grid; align-content: start; gap: var(--space-5); max-width: 880px; }
    .appearance__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .group { border: 0; padding: 0; min-width: 0; }
    .group__legend { padding: 0; margin-bottom: var(--space-3); font-size: var(--fs-2); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .skins { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
    .skin, .motion { display: flex; gap: var(--space-3); align-items: center; padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); cursor: pointer; }
    .skin:has(input:checked), .motion:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .skin:has(input:focus-visible), .motion:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
    .skin__swatch { display: inline-flex; flex: none; width: 56px; height: 36px; overflow: hidden; border: 1px solid var(--line-strong); border-radius: var(--btn-radius); }
    .skin__swatch span { flex: 1; }
    .skin__text { display: grid; min-width: 0; flex: 1; }
    .skin__name { font-weight: 600; font-size: var(--fs-3); }
    .skin__tag { font-size: var(--fs-1); color: var(--fg-muted); }
    .motions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); }
    .motion { display: grid; align-items: start; gap: 2px; }
    .motion__name { font-weight: 600; font-size: var(--fs-3); }
    .motion__text { font-size: var(--fs-1); color: var(--fg-muted); }
    .group__note { margin-top: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .try { display: flex; align-items: center; gap: var(--space-4); margin-top: var(--space-3); }
    .try__stage { display: flex; align-items: center; gap: var(--space-3); }
    .try__label { font-size: var(--fs-1); color: var(--fg-muted); }
    .try__box { width: 72px; height: 40px; background: var(--btn-primary-bg); border: var(--btn-primary-border); border-radius: var(--btn-radius); }
  }
</style>
