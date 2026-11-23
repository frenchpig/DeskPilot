<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
  import Copy from 'phosphor-svelte/lib/Copy';
  import DownloadSimple from 'phosphor-svelte/lib/DownloadSimple';
  import Play from 'phosphor-svelte/lib/Play';
  import UploadSimple from 'phosphor-svelte/lib/UploadSimple';
  import { MOTION_LEVELS, type MotionLevel } from '../../lib/motion/engine.ts';
  import { palette } from '../../lib/stores/index.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { detailOf } from '../../lib/theme/detail.svelte.ts';
  import { THEMES, themeById, type SkinId } from '../../lib/theme/registry.ts';
  import type { ThemeFamily } from '../../lib/theme/types.ts';
  import Mascot from '../shell/Mascot.svelte';
  import { mascotChoice } from '../shell/mascot-choice.svelte.ts';
  import { mascotsOf } from '../shell/mascot-choice.ts';
  import type { MascotPose, MascotState } from '../shell/mascot.ts';
  import {
    APPEARANCE_DEFAULTS, MAX_IMPORT_BYTES, SIZES, SIZE_COPY, exportAppearance, importAppearance, sameAppearance, type Appearance,
  } from './appearance.ts';
  import { sizePref } from './appearance.svelte.ts';

  const MOTION_COPY: Record<MotionLevel, { name: string; text: string }> = {
    full: { name: 'Completo', text: 'Transiciones de vista, muelles y efectos ambientales de la piel.' },
    subtle: { name: 'Sutil', text: 'Solo fundidos cortos. Sin rebotes ni efectos ambientales.' },
    none: { name: 'Ninguno', text: 'Todo cambia al instante. Los cursores quedan fijos.' },
  };
  /** Estados y poses que dibuja la mascota de la piel activa. */
  const MASCOT_STATES: readonly { mood: MascotState; label: string }[] = [
    { mood: 'idle', label: 'Inactiva' }, { mood: 'running', label: 'Trabajando' }, { mood: 'waiting', label: 'Esperando' },
    { mood: 'ok', label: 'Terminada' }, { mood: 'error', label: 'Error' }, { mood: 'killed', label: 'Detenida' },
  ];
  const MASCOT_POSES: readonly { pose: MascotPose; label: string }[] = [
    { pose: 'search', label: 'Buscando' }, { pose: 'edit', label: 'Editando' }, { pose: 'shell', label: 'Terminal' },
    { pose: 'spawn', label: 'Delegando' }, { pose: 'web', label: 'Web' }, { pose: 'think', label: 'Pensando' },
  ];
  /** Familias del selector de pieles, en el orden en que se muestran. */
  const FAMILIES: readonly { family: ThemeFamily; label: string }[] = [
    { family: 'clasica', label: 'Clásicas' }, { family: 'alma', label: 'Con alma' },
  ];
  const FIELD_NAMES: Record<keyof Appearance, string> = { skin: 'piel', motion: 'movimiento', size: 'tamaño', mascot: 'mascota' };
  const FILE_NAME = 'agent-team-apariencia.json';

  /** Aviso ligado a las preferencias con que se produjo: deja de mostrarse en cuanto estas cambian. */
  type Status = { tone: 'ok' | 'error'; text: string; key: string };

  const snapshot = (): Appearance => ({ skin: prefs.skin, motion: prefs.motion, size: sizePref.size, mascot: mascotChoice.of(prefs.skin, themeById(prefs.skin).mascot) });
  const keyOf = (a: Appearance): string => `${a.skin}|${a.motion}|${a.size}|${a.mascot}`;

  /** Lo guardado: la vista cambia las preferencias al instante (vista previa) y esto marca a qué volver al cancelar. */
  let saved = $state<Appearance>(snapshot());
  /** Huella de las preferencias tras el último cambio hecho desde esta vista; si difiere de la vigente, el cambio vino de fuera. */
  let expected = keyOf(snapshot());
  /** Preferencias vigentes en la última comprobación, para saber qué campos cambiaron desde fuera. */
  let lastSeen: Appearance = snapshot();
  let replay = $state(0);
  let status = $state<Status | null>(null);
  let text = $state(exportAppearance(snapshot()));
  let edited = $state(false);
  let fileInput = $state<HTMLInputElement>();

  const current = $derived<Appearance>({ skin: prefs.skin, motion: prefs.motion, size: sizePref.size, mascot: mascotChoice.of(prefs.skin, themeById(prefs.skin).mascot) });
  /** Pieles por familia; una familia sin pieles no se pinta. */
  const skinGroups = $derived(FAMILIES.map((f) => ({ ...f, themes: THEMES.filter((t) => t.family === f.family) })).filter((g) => g.themes.length > 0));
  const catalog = $derived(mascotsOf(prefs.skin));
  /** Descripción de una figura: viene del detalle lazy de la piel activa (la galería no carga el de las demás). */
  const mascotText = (kind: string): string => detailOf(prefs.skin)?.mascotTexts[kind] ?? '';
  const dirty = $derived(!sameAppearance(current, saved));
  const changes = $derived((Object.keys(current) as (keyof Appearance)[]).filter((k) => current[k] !== saved[k]).map((k) => FIELD_NAMES[k]));

  /** El cuadro de JSON sigue a las preferencias mientras el usuario no lo haya editado. */
  $effect(() => {
    const next = exportAppearance(current);
    if (!edited) text = next;
  });

  /**
   * Un cambio que no hizo esta vista (p. ej. «Siguiente piel» de la paleta) ya está aplicado y persistido: pasa a ser
   * lo guardado en esos campos, sin tocar la vista previa pendiente de los demás.
   */
  $effect(() => {
    const now = current;
    untrack(() => {
      if (keyOf(now) !== expected) {
        const external = (Object.keys(now) as (keyof Appearance)[]).filter((k) => now[k] !== lastSeen[k]);
        saved = { ...saved, ...Object.fromEntries(external.map((k) => [k, now[k]])) };
        expected = keyOf(now);
      }
      lastSeen = { ...now };
    });
  });

  /** Una vista previa sin guardar no sobrevive a salir de la pantalla, y se avisa de que se descartó. */
  onDestroy(() => {
    if (!dirty) return;
    const lost = changes.join(', ');
    apply(saved);
    palette.say(`Vista previa descartada: ${lost}.`);
  });

  /**
   * Cambia preferencias desde esta vista y recuerda la huella resultante para distinguirlas de los cambios externos.
   *
   * @param change aplica el cambio (síncrono).
   */
  function mutate(change: () => void): void {
    change();
    expected = keyOf(snapshot());
  }

  function apply(a: Appearance): void {
    mutate(() => {
      prefs.setSkin(a.skin);
      prefs.setMotion(a.motion);
      sizePref.set(a.size);
      mascotChoice.set(a.skin, a.mascot);
    });
  }

  /**
   * Deja un aviso en la barra de guardado.
   *
   * @param tone `ok` o `error`.
   * @param message texto.
   * @param after preferencias que quedan tras la acción (por defecto, las vigentes).
   */
  function say(tone: Status['tone'], message: string, after: Appearance = current): void {
    status = { tone, text: message, key: keyOf(after) };
  }

  function save(): void {
    saved = { ...current };
    say('ok', 'Apariencia guardada.');
  }

  function cancel(): void {
    apply(saved);
    status = null;
  }

  function restore(): void {
    apply(APPEARANCE_DEFAULTS);
    say('ok', 'Valores por defecto en vista previa. Guarda para conservarlos.', APPEARANCE_DEFAULTS);
  }

  /**
   * Valida el JSON y lo aplica como vista previa.
   *
   * @param source texto del archivo.
   */
  function importText(source: string): void {
    const result = importAppearance(source, current);
    if (!result.ok) {
      say('error', result.error);
      return;
    }
    apply(result.value);
    edited = false;
    say('ok', result.changed.length > 0 ? `Importado: cambia ${result.changed.map((k) => FIELD_NAMES[k]).join(', ')}. Guarda para conservarlo.` : 'Importado: ya tenías esa apariencia.', result.value);
  }

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(exportAppearance(current));
      say('ok', 'JSON copiado al portapapeles.');
    } catch {
      say('error', 'No se pudo copiar: selecciona el texto y cópialo a mano.');
    }
  }

  function download(): void {
    const url = URL.createObjectURL(new Blob([exportAppearance(current)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = FILE_NAME;
    link.click();
    URL.revokeObjectURL(url);
    say('ok', `Descargado ${FILE_NAME}.`);
  }

  async function onFile(e: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      say('error', `El archivo supera ${MAX_IMPORT_BYTES / 1024} KiB.`);
      return;
    }
    text = await file.text();
    importText(text);
  }
</script>

<div class="appearance" data-view="apariencia">
  <header class="head" data-role="viewhead">
    <div>
      <h2 class="appearance__title">Apariencia</h2>
      <p class="head__lead">Los cambios se ven al instante. Guárdalos o cancela para volver a lo anterior.</p>
    </div>
    <button class="btn" type="button" onclick={restore}><ArrowCounterClockwise size={14} aria-hidden="true" />Restaurar valores</button>
  </header>

  <fieldset class="group">
    <legend class="group__legend">Piel</legend>
    {#each skinGroups as g (g.family)}
      <div role="group" aria-labelledby="skins-{g.family}">
        <h3 class="skins__family" id="skins-{g.family}">{g.label}</h3>
        <div class="skins">
          {#each g.themes as t (t.id)}
            <label class="skin hv" data-skin-option={t.id}>
              <input class="sr-only" type="radio" name="skin" value={t.id} checked={prefs.skin === t.id} onchange={() => mutate(() => prefs.setSkin(t.id as SkinId))} />
              <span class="skin__swatch" aria-hidden="true">
                {#each t.swatch as c}<span style:background={c}></span>{/each}
              </span>
              <span class="skin__text">
                <span class="skin__name"><span class="skin__title">{t.name}</span>{#if prefs.skin === t.id}<span class="chip" data-tone="accent">Activa</span>{/if}</span>
                <span class="skin__tag">{t.tagline}</span>
              </span>
            </label>
          {/each}
        </div>
      </div>
    {/each}
  </fieldset>

  <fieldset class="group">
    <legend class="group__legend">Movimiento</legend>
    <div class="motions">
      {#each MOTION_LEVELS as level}
        <label class="motion hv">
          <input class="sr-only" type="radio" name="motion" value={level} checked={prefs.motion === level} onchange={() => mutate(() => prefs.setMotion(level))} />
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

  <fieldset class="group">
    <legend class="group__legend">Sonido</legend>
    <label class="motion hv">
      <input class="sr-only" type="checkbox" role="switch" checked={prefs.sound} onchange={(e) => prefs.setSound(e.currentTarget.checked)} />
      <span class="motion__name">{prefs.sound ? 'Sonidos de la app' : 'Sonidos silenciados'}{#if prefs.sound} <span class="chip" data-tone="accent">Activo</span>{/if}</span>
      <span class="motion__text">Duda, fallo, fin de turno, envío y confirmación. El ajuste ui.notify en off los apaga del todo; reducir el movimiento del sistema también.</span>
    </label>
  </fieldset>

  <section class="group" aria-labelledby="mascot-title">
    <h3 id="mascot-title" class="group__legend">Mascota de la piel</h3>
    <div class="figures" role="radiogroup" aria-label="Mascota de {themeById(prefs.skin).name}">
      {#each catalog as { kind: id, name } (id)}
        <label class="figure hv" data-mascot-option={id}>
          <input class="sr-only" type="radio" name="mascot" value={id} checked={current.mascot === id} onchange={() => mutate(() => mascotChoice.set(prefs.skin, id))} />
          <span class="figure__art" aria-hidden="true"><Mascot kind={id} mood="idle" size="sm" /></span>
          <span class="figure__text">
            <span class="figure__name">{name}{#if current.mascot === id} <span class="chip" data-tone="accent">Activa</span>{/if}</span>
            <span class="figure__tag">{mascotText(id)}</span>
          </span>
        </label>
      {/each}
    </div>
    <ul class="mascots" aria-label="Estados de la mascota">
      {#each MASCOT_STATES as m (m.mood)}
        <li class="mascots__cell" data-mascot-state={m.mood}><Mascot mood={m.mood} /><span class="mascots__label">{m.label}</span></li>
      {/each}
    </ul>
    <ul class="mascots" aria-label="Poses según la herramienta en curso">
      {#each MASCOT_POSES as m (m.pose)}
        <li class="mascots__cell" data-mascot-pose={m.pose}><Mascot mood="running" pose={m.pose} /><span class="mascots__label">{m.label}</span></li>
      {/each}
    </ul>
  </section>

  <fieldset class="group">
    <legend class="group__legend">Tamaño</legend>
    <div class="sizes">
      {#each SIZES as size}
        <label class="size hv" data-size-option={size}>
          <input class="sr-only" type="radio" name="size" value={size} checked={sizePref.size === size} onchange={() => mutate(() => sizePref.set(size))} />
          <span class="size__sample" aria-hidden="true" data-sample={size}>Aa</span>
          <span class="size__name">{SIZE_COPY[size].name}</span>
          <span class="size__text">{SIZE_COPY[size].text}</span>
        </label>
      {/each}
    </div>
  </fieldset>

  <section class="group share" aria-labelledby="share-title">
    <h3 id="share-title" class="group__legend">Importar y exportar</h3>
    <p class="group__note">La apariencia se guarda en este equipo. Expórtala para llevarla a otro o para respaldarla.</p>
    <label class="share__label" for="appearance-json">Archivo de apariencia (JSON)</label>
    <textarea id="appearance-json" class="field share__text" rows="8" spellcheck="false" bind:value={text} oninput={() => (edited = true)}></textarea>
    <div class="share__row">
      <button class="btn" type="button" onclick={() => void copy()}><Copy size={14} aria-hidden="true" />Copiar</button>
      <button class="btn" type="button" onclick={download}><DownloadSimple size={14} aria-hidden="true" />Descargar</button>
      <button class="btn" type="button" onclick={() => fileInput?.click()}><UploadSimple size={14} aria-hidden="true" />Cargar archivo</button>
      <button class="btn btn--primary" type="button" onclick={() => importText(text)}>Aplicar el JSON</button>
      <input bind:this={fileInput} class="sr-only" type="file" accept="application/json,.json" tabindex="-1" aria-label="Elegir un archivo de apariencia" onchange={onFile} />
    </div>
  </section>

  <div class="savebar" data-dirty={dirty}>
    <p class="savebar__text" role="status" aria-live="polite">
      {#if status && status.key === keyOf(current)}<span class="savebar__status" data-tone={status.tone}>{status.text}</span>
      {:else if dirty}Sin guardar: {changes.join(', ')}.
      {:else}Todo guardado.{/if}
    </p>
    <div class="savebar__actions">
      <button class="btn" type="button" disabled={!dirty} onclick={cancel}>Cancelar</button>
      <button class="btn btn--primary" type="button" disabled={!dirty} onclick={save}>Guardar</button>
    </div>
  </div>
</div>

<style>
  @layer components {
    .appearance { flex: 1; min-height: 0; overflow: auto; padding: var(--space-5) var(--space-5) 0; display: flex; flex-direction: column; gap: var(--space-5); }
    /* El contenido se limita a una medida legible; la barra de guardado ocupa todo el ancho. */
    .appearance > :not(.savebar) { flex: none; max-width: 920px; width: 100%; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-4); }
    .appearance__title { font-size: var(--fs-5); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .head__lead { margin-top: 2px; font-size: var(--fs-2); color: var(--fg-muted); }
    .group { border: 0; padding: 0; min-width: 0; }
    .group__legend { padding: 0; margin-bottom: var(--space-3); font-size: var(--fs-2); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .skins { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-3); }
    .skins__family { margin: var(--space-3) 0 var(--space-2); font-size: var(--fs-1); font-weight: 600; color: var(--fg-subtle); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .skins__family:first-child { margin-top: 0; }
    .skin, .motion, .size { display: flex; gap: var(--space-3); align-items: center; padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); cursor: pointer; }
    .skin:has(input:checked), .motion:has(input:checked), .size:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .skin:has(input:focus-visible), .motion:has(input:focus-visible), .size:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
    .skin { display: grid; align-content: start; gap: var(--space-2); padding: var(--space-2); }
    .skin__swatch { display: flex; width: 100%; height: 28px; overflow: hidden; border: 1px solid var(--line-strong); border-radius: var(--btn-radius); }
    .skin__swatch span { flex: 1; }
    .skin__text { display: grid; min-width: 0; }
    .skin__name { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); font-weight: 600; font-size: var(--fs-2); }
    .skin__title { min-width: 0; overflow-wrap: anywhere; }
    .skin__tag { font-size: var(--fs-1); color: var(--fg-muted); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .motions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); }
    .motion { display: grid; align-items: start; gap: 2px; }
    .motion__name { font-weight: 600; font-size: var(--fs-3); }
    .motion__text { font-size: var(--fs-1); color: var(--fg-muted); }
    .figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin-bottom: var(--space-3); }
    .figure { display: flex; gap: var(--space-3); align-items: center; padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); cursor: pointer; }
    .figure:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .figure:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
    .figure__art { display: grid; place-items: center; flex: none; min-width: 52px; }
    .figure__text { display: grid; min-width: 0; flex: 1; }
    .figure__name { font-weight: 600; font-size: var(--fs-3); }
    .figure__tag { font-size: var(--fs-1); color: var(--fg-muted); }
    .mascots { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--space-3); margin: 0 0 var(--space-3); padding: 0; list-style: none; }
    .mascots__cell { display: grid; justify-items: center; align-content: end; gap: var(--space-2); min-width: 0; padding: var(--space-3) var(--space-2); border: 1px solid var(--line); border-radius: var(--pane-radius); background: var(--surface-1); }
    .mascots__label { font-size: var(--fs-1); color: var(--fg-muted); }
    .sizes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-3); }
    .size { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-areas: 'sample name' 'sample text'; column-gap: var(--space-3); row-gap: 0; align-items: center; }
    .size__sample { grid-area: sample; display: grid; place-items: center; width: 40px; height: 40px; font-weight: 600; border: 1px solid var(--line-strong); border-radius: var(--btn-radius); color: var(--accent-text); }
    .size__sample[data-sample='sm'] { font-size: 11px; }
    .size__sample[data-sample='md'] { font-size: 14px; }
    .size__sample[data-sample='lg'] { font-size: 17px; }
    .size__sample[data-sample='xl'] { font-size: 21px; }
    .size__name { grid-area: name; font-weight: 600; font-size: var(--fs-3); align-self: end; }
    .size__text { grid-area: text; font-size: var(--fs-1); color: var(--fg-muted); align-self: start; }
    .group__note { margin-bottom: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .try { display: flex; align-items: center; gap: var(--space-4); margin-top: var(--space-3); }
    .try__stage { display: flex; align-items: center; gap: var(--space-3); }
    .try__label { font-size: var(--fs-1); color: var(--fg-muted); }
    .try__box { width: 72px; height: 40px; background: var(--btn-primary-bg); border: var(--btn-primary-border); border-radius: var(--btn-radius); }
    .share { display: grid; gap: var(--space-2); }
    .share .group__note { margin-bottom: 0; }
    .share__label { font-size: var(--fs-2); font-weight: 600; }
    .share__text { height: auto; resize: vertical; font-family: var(--font-mono); font-size: var(--fs-1); line-height: 1.45; }
    .share__row { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .savebar {
      position: sticky; bottom: 0; flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--space-4);
      margin-inline: calc(var(--space-5) * -1); padding: var(--space-3) var(--space-5); background: var(--bg); border-top: 1px solid var(--line-strong);
    }
    .motion__name .chip { margin-left: var(--space-2); }
    .savebar[data-dirty='true'] { border-top-color: var(--warn); }
    .savebar__text { font-size: var(--fs-2); color: var(--fg-muted); }
    .savebar[data-dirty='true'] .savebar__text { color: var(--fg); }
    .savebar__status[data-tone='ok'] { color: var(--ok); }
    .savebar__status[data-tone='error'] { color: var(--danger); }
    .savebar__actions { display: flex; gap: var(--space-2); }
    @media (max-width: 1100px) { .skins { grid-template-columns: repeat(2, minmax(0, 1fr)); } .sizes { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  }
</style>
