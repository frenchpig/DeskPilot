import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { applyLabel, parsePreview, parseSaved, parseSettingFields, type ApplyWhen, type SettingField } from './catalog.ts';

export type EditorPhase = 'idle' | 'loading' | 'ready' | 'error';

/** Cambio con riesgo que espera la confirmación explícita del usuario. */
export interface PendingRisk {
  id: string;
  /** Texto nuevo; `null` si se restaura el valor por defecto. */
  text: string | null;
  risk: string;
  apply: ApplyWhen;
}

/** El archivo cambió fuera de la app mientras se editaba. */
export interface Conflict {
  id: string;
  /** Lo que el usuario quería guardar; `null` si pedía restaurar el valor por defecto. */
  mine: string | null;
  /** Valor que tiene ahora el archivo. */
  theirs: string;
}

export interface Feedback {
  tone: 'ok' | 'info';
  text: string;
}

/** Cómo terminó un intento de guardar. */
export type SaveResult = 'saved' | 'confirm' | 'conflict' | 'invalid' | 'error';

interface Hooks {
  /** Se llama tras guardar una opción (p. ej. para releer los atajos cuando cambia `[keys]`). */
  onSaved?: (field: SettingField) => void;
}

/**
 * Editor del perfil de configuración: lista las opciones del servicio y guarda cada cambio con la
 * vista previa, la confirmación de riesgos y el control de revisión del archivo (`settings_*`).
 */
export class ConfigEditor {
  phase = $state<EditorPhase>('idle');
  loadError = $state<string | null>(null);
  path = $state<string | null>(null);
  revision = $state<string | null>(null);
  fields = $state.raw<SettingField[]>([]);
  /** Valores escritos y aún sin guardar, por id. */
  drafts = $state.raw<Record<string, string>>({});
  /** Motivo por el que una opción no se pudo guardar, por id (validación del servicio o fallo de red). */
  errors = $state.raw<Record<string, string>>({});
  pending = $state.raw<PendingRisk | null>(null);
  conflict = $state.raw<Conflict | null>(null);
  feedback = $state.raw<Feedback | null>(null);
  /** Id de la opción que se está guardando. */
  saving = $state<string | null>(null);

  constructor(private readonly hooks: Hooks = {}) {}

  field(id: string): SettingField | undefined {
    return this.fields.find((f) => f.id === id);
  }

  /** Valor que muestra el control: lo escrito, o el vigente. */
  valueOf(id: string): string {
    return this.drafts[id] ?? this.field(id)?.value ?? '';
  }

  /** Hay un valor escrito distinto del vigente. */
  isDirty(id: string): boolean {
    const draft = this.drafts[id];
    return draft !== undefined && draft !== this.field(id)?.value;
  }

  get dirtyCount(): number {
    return Object.keys(this.drafts).filter((id) => this.isDirty(id)).length;
  }

  /**
   * Lee las opciones y la revisión del archivo. Conserva los valores escritos que siguen siendo distintos de los vigentes.
   *
   * @param ipc cliente.
   */
  async load(ipc: IpcClient): Promise<void> {
    this.phase = this.fields.length > 0 ? this.phase : 'loading';
    this.loadError = null;
    try {
      const doc = await ipc.call('settings_get', {});
      this.fields = parseSettingFields(doc.fields);
      this.path = doc.path ?? null;
      this.revision = doc.revision ?? null;
      this.drafts = Object.fromEntries(Object.entries(this.drafts).filter(([id, text]) => this.field(id) && this.field(id)?.value !== text));
      this.phase = 'ready';
    } catch (e) {
      this.loadError = toIpcError(e).message;
      this.phase = 'error';
    }
  }

  setDraft(id: string, text: string): void {
    this.drafts = { ...this.drafts, [id]: text };
    this.clearError(id);
    if (this.pending?.id === id) this.pending = null;
  }

  /** Descarta lo escrito en una opción. */
  discard(id: string): void {
    const { [id]: _removed, ...rest } = this.drafts;
    this.drafts = rest;
    this.clearError(id);
    if (this.pending?.id === id) this.pending = null;
    if (this.conflict?.id === id) this.conflict = null;
  }

  /**
   * Guarda lo escrito en una opción.
   *
   * @param ipc cliente.
   * @param id opción.
   * @returns cómo terminó: `confirm` si hay un riesgo que confirmar antes de guardar.
   */
  save(ipc: IpcClient, id: string): Promise<SaveResult> {
    return this.commit(ipc, id, this.valueOf(id), false);
  }

  /** Restaura el valor por defecto de una opción. */
  reset(ipc: IpcClient, id: string): Promise<SaveResult> {
    return this.commit(ipc, id, null, false);
  }

  /** Guarda el cambio con riesgo que el usuario acaba de confirmar. */
  async confirmPending(ipc: IpcClient): Promise<SaveResult> {
    const pending = this.pending;
    if (!pending) return 'error';
    this.pending = null;
    return this.commit(ipc, pending.id, pending.text, true);
  }

  cancelPending(): void {
    this.pending = null;
  }

  /** Reintenta el cambio del usuario sobre la versión nueva del archivo, tras verla. */
  async keepMine(ipc: IpcClient): Promise<SaveResult> {
    const conflict = this.conflict;
    if (!conflict) return 'error';
    this.conflict = null;
    return this.commit(ipc, conflict.id, conflict.mine, false);
  }

  /** Acepta la versión nueva del archivo y descarta el cambio propio. */
  keepTheirs(): void {
    const id = this.conflict?.id;
    this.conflict = null;
    if (id) this.discard(id);
  }

  private clearError(id: string): void {
    if (!(id in this.errors)) return;
    const { [id]: _removed, ...rest } = this.errors;
    this.errors = rest;
  }

  /**
   * Valida con `settings_preview` y guarda con `settings_save` condicionado a la revisión leída.
   *
   * @param text valor nuevo; `null` restaura el de por defecto.
   * @param confirmRisk el usuario ya aceptó el riesgo mostrado.
   */
  private async commit(ipc: IpcClient, id: string, text: string | null, confirmRisk: boolean): Promise<SaveResult> {
    const field = this.field(id);
    const known = this.revision;
    if (!field || known === null) return 'error';
    this.saving = id;
    this.feedback = null;
    const edit = { section: field.section, key: field.key, text: text === null ? null : text, reset: text === null };
    try {
      const preview = parsePreview(await ipc.call('settings_preview', edit));
      if (preview.revision !== known) return await this.markConflict(ipc, field, text);
      if (preview.risk && !confirmRisk) {
        this.pending = { id, text, risk: preview.risk, apply: preview.apply };
        return 'confirm';
      }
      const saved = parseSaved(await ipc.call('settings_save', { ...edit, revision: known, confirm_risk: confirmRisk }));
      this.revision = saved.revision;
      await this.afterSave(ipc, field, preview.apply);
      return 'saved';
    } catch (e) {
      const error = toIpcError(e);
      if (error.code === 'conflict') return await this.markConflict(ipc, field, text);
      this.errors = { ...this.errors, [id]: error.message };
      return error.code === 'invalid_request' || error.code === 'remote' ? 'invalid' : 'error';
    } finally {
      this.saving = null;
    }
  }

  /** Relee el archivo y deja a la vista lo que cambió fuera de la app. */
  private async markConflict(ipc: IpcClient, field: SettingField, mine: string | null): Promise<SaveResult> {
    await this.load(ipc);
    this.conflict = { id: field.id, mine, theirs: this.field(field.id)?.value ?? '' };
    return 'conflict';
  }

  private async afterSave(ipc: IpcClient, field: SettingField, apply: ApplyWhen): Promise<void> {
    const { [field.id]: _removed, ...rest } = this.drafts;
    this.drafts = rest;
    await this.load(ipc);
    this.feedback = { tone: 'ok', text: `${field.id} guardado. ${applyLabel(apply)}.` };
    this.hooks.onSaved?.(field);
  }
}
