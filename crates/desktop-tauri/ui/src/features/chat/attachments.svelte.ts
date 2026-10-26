/**
 * Adjuntos del compositor: imágenes (PNG, JPEG, GIF, WebP) y PDF. El archivo se sube al servicio
 * (`attachment_add_bytes` / `attachment_add_path`, que por debajo usan `bridge_put_file` y `sessions_attach`),
 * `Send.attachments` lleva el id que devuelve, y quitar un adjunto lo libera (`sessions_detach`).
 */
import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { Attachment } from '../../lib/ipc/gen/Attachment.ts';

/** Tamaño máximo de un adjunto (igual que el servicio y el puente). */
export const MAX_ATTACHMENT_BYTES = 16 * 1024 * 1024;
/** Adjuntos pendientes por mensaje. */
export const MAX_PENDING = 8;
export const EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf'] as const;

export type MediaType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'application/pdf';

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0): boolean => sig.every((v, i) => b[at + i] === v);

/**
 * Tipo de un archivo por sus primeros bytes (la extensión no basta: el servicio también valida el contenido).
 *
 * @param b contenido.
 * @returns el tipo, o `null` si no es una imagen ni un PDF admitidos.
 */
export function sniffMediaType(b: Uint8Array): MediaType | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  return null;
}

/**
 * Comprueba la extensión de una ruta (para archivos soltados que aún no se leyeron).
 *
 * @param name nombre o ruta.
 * @returns el motivo del rechazo, o `null` si se admite.
 */
export function checkExtension(name: string): string | null {
  const ext = name.split(/[\\/]/).pop()?.split('.').pop()?.toLowerCase() ?? '';
  return (EXTENSIONS as readonly string[]).includes(ext) ? null : `${name}: no es una imagen (PNG, JPEG, GIF, WebP) ni un PDF`;
}

/**
 * Comprueba el contenido de un archivo antes de subirlo.
 *
 * @param name nombre visible.
 * @param bytes contenido.
 * @returns el motivo del rechazo, o `null` si se admite.
 */
export function checkBytes(name: string, bytes: Uint8Array): string | null {
  if (bytes.length === 0) return `${name}: el archivo está vacío`;
  if (bytes.length > MAX_ATTACHMENT_BYTES) return `${name}: pesa más de ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MiB`;
  return sniffMediaType(bytes) ? null : `${name}: no es una imagen (PNG, JPEG, GIF, WebP) ni un PDF`;
}

/** Cómo llegan los archivos al servicio. */
export interface Uploader {
  addBytes(name: string, bytes: Uint8Array): Promise<Attachment>;
  addPath(path: string): Promise<Attachment>;
  remove(id: string): Promise<void>;
}

type Loose = (cmd: string, ...args: unknown[]) => Promise<unknown>;

/**
 * Subida de adjuntos del cliente real (cuerpo binario crudo por IPC) o del simulado.
 *
 * @param ipc cliente activo.
 */
export function createUploader(ipc: IpcClient): Uploader {
  const call = ipc.call.bind(ipc) as unknown as Loose;
  return {
    async addBytes(name, bytes) {
      if (ipc.kind === 'mock') return (await call('attachment_add_bytes', { name, bytes: bytes.length, media_type: sniffMediaType(bytes) ?? '' })) as Attachment;
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<Attachment>('attachment_add_bytes', bytes, { headers: { 'x-name': encodeURIComponent(name) } });
    },
    addPath: (path) => ipc.call('attachment_add_path', { path }),
    remove: (id) => ipc.call('attachment_remove', { id }),
  };
}

export interface Pending {
  /** Clave local estable (la subida puede tardar y el id del servicio aún no existe). */
  key: string;
  name: string;
  bytes: number;
  mediaType: string;
  /** Id del servicio, listo para `Send.attachments`. */
  id: string | null;
  status: 'uploading' | 'ready' | 'error';
  error: string | null;
  /** URL de vista previa de una imagen (se libera al quitarla). */
  preview: string | null;
}

let counter = 0;

/** Adjuntos pendientes por sesión. */
export class AttachmentsStore {
  private map = $state.raw(new Map<string, Pending[]>());

  list(session: string | null): Pending[] {
    return (session && this.map.get(session)) || NONE;
  }

  /** Ids de los adjuntos subidos, para `Send`. */
  ready(session: string | null): string[] {
    return this.list(session).flatMap((p) => (p.status === 'ready' && p.id ? [p.id] : []));
  }

  /** Hay subidas en curso (no se debe enviar todavía). */
  uploading(session: string | null): boolean {
    return this.list(session).some((p) => p.status === 'uploading');
  }

  /**
   * Sube bytes (imagen pegada o archivo soltado en el navegador).
   *
   * @returns `true` si se añadió; `false` con el motivo en la lista (estado `error`) si se rechazó.
   */
  async addBytes(up: Uploader, session: string, name: string, bytes: Uint8Array, preview: Blob | null = null): Promise<boolean> {
    const problem = this.room(session) ?? checkBytes(name, bytes);
    const item = this.begin(session, name, bytes.length, sniffMediaType(bytes) ?? '', preview);
    if (problem) return this.fail(session, item.key, problem);
    return this.finish(session, item.key, () => up.addBytes(name, bytes));
  }

  /** Sube un archivo del disco local por su ruta (arrastrar y soltar en la app de escritorio). */
  async addPath(up: Uploader, session: string, path: string): Promise<boolean> {
    const name = path.split(/[\\/]/).pop() || path;
    const problem = this.room(session) ?? checkExtension(path);
    const item = this.begin(session, name, 0, '', null);
    if (problem) return this.fail(session, item.key, problem);
    return this.finish(session, item.key, () => up.addPath(path));
  }

  /** Quita un adjunto y lo libera en el servicio. */
  async remove(up: Uploader, session: string, key: string): Promise<void> {
    const item = this.list(session).find((p) => p.key === key);
    if (!item) return;
    this.replace(session, this.list(session).filter((p) => p.key !== key));
    if (item.preview) URL.revokeObjectURL(item.preview);
    if (item.id) await up.remove(item.id).catch(() => undefined);
  }

  /** Vacía la lista tras un envío (el servicio ya consumió los adjuntos: no hay que liberarlos). */
  consumed(session: string): void {
    for (const p of this.list(session)) if (p.preview) URL.revokeObjectURL(p.preview);
    this.replace(session, []);
  }

  private room(session: string): string | null {
    return this.list(session).length >= MAX_PENDING ? `Como máximo ${MAX_PENDING} adjuntos por mensaje` : null;
  }

  private begin(session: string, name: string, bytes: number, mediaType: string, preview: Blob | null): Pending {
    const item: Pending = {
      key: `att-${++counter}`, name, bytes, mediaType, id: null, status: 'uploading', error: null,
      preview: preview && mediaType.startsWith('image/') ? URL.createObjectURL(preview) : null,
    };
    this.replace(session, [...this.list(session), item]);
    return item;
  }

  private async finish(session: string, key: string, run: () => Promise<Attachment>): Promise<boolean> {
    try {
      const a = await run();
      this.patch(session, key, { id: a.id, name: a.name, bytes: a.bytes, mediaType: a.media_type, status: 'ready' });
      return true;
    } catch (e) {
      return this.fail(session, key, toIpcError(e).message);
    }
  }

  private fail(session: string, key: string, error: string): false {
    this.patch(session, key, { status: 'error', error });
    return false;
  }

  /** Descarta un adjunto con error (el aviso ya se mostró). */
  dismiss(session: string, key: string): void {
    const item = this.list(session).find((p) => p.key === key);
    if (item?.preview) URL.revokeObjectURL(item.preview);
    this.replace(session, this.list(session).filter((p) => p.key !== key));
  }

  private patch(session: string, key: string, patch: Partial<Pending>): void {
    this.replace(session, this.list(session).map((p) => (p.key === key ? { ...p, ...patch } : p)));
  }

  private replace(session: string, list: Pending[]): void {
    const next = new Map(this.map);
    if (list.length === 0) next.delete(session);
    else next.set(session, list);
    this.map = next;
  }
}

const NONE: Pending[] = [];

export const attachments = new AttachmentsStore();
