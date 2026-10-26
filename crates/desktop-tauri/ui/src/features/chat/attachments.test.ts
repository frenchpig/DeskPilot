// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Attachment } from '../../lib/ipc/gen/Attachment.ts';
import { checkBytes, checkExtension, AttachmentsStore, createUploader, MAX_ATTACHMENT_BYTES, MAX_PENDING, sniffMediaType, type Uploader } from './attachments.svelte.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PDF = new TextEncoder().encode('%PDF-1.7 ...');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const GIF = new TextEncoder().encode('GIF89a...');
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

function uploader(over: Partial<Uploader> = {}): Uploader & { added: string[]; removed: string[] } {
  let n = 0;
  const added: string[] = [];
  const removed: string[] = [];
  const make = (name: string): Attachment => ({ id: `att-${++n}`, name, bytes: 100, media_type: 'image/png' });
  return {
    added,
    removed,
    addBytes: async (name) => { added.push(name); return make(name); },
    addPath: async (path) => { added.push(path); return make(path.split(/[\\/]/).pop() ?? path); },
    remove: async (id) => { removed.push(id); },
    ...over,
  };
}

describe('formatos admitidos', () => {
  it('reconoce cada formato por sus primeros bytes', () => {
    expect(sniffMediaType(PNG)).toBe('image/png');
    expect(sniffMediaType(JPEG)).toBe('image/jpeg');
    expect(sniffMediaType(GIF)).toBe('image/gif');
    expect(sniffMediaType(WEBP)).toBe('image/webp');
    expect(sniffMediaType(PDF)).toBe('application/pdf');
    expect(sniffMediaType(new TextEncoder().encode('RIFF....WAVE'))).toBeNull();
    expect(sniffMediaType(new Uint8Array())).toBeNull();
  });

  it('rechaza lo vacío, lo enorme y lo que no es imagen ni PDF', () => {
    expect(checkBytes('a.png', PNG)).toBeNull();
    expect(checkBytes('a.png', new Uint8Array())).toMatch(/vacío/);
    expect(checkBytes('a.png', new Uint8Array(MAX_ATTACHMENT_BYTES + 1))).toMatch(/pesa más de 16 MiB/);
    expect(checkBytes('a.txt', new TextEncoder().encode('hola'))).toMatch(/no es una imagen/);
  });

  it('comprueba la extensión de una ruta', () => {
    expect(checkExtension('C:\\fotos\\a.PNG')).toBeNull();
    expect(checkExtension('/tmp/x.pdf')).toBeNull();
    expect(checkExtension('/tmp/x.exe')).toMatch(/no es una imagen/);
    expect(checkExtension('/tmp/sinextension')).toMatch(/no es una imagen/);
  });
});

describe('adjuntos pendientes', () => {
  it('sube, lista los ids listos y los consume al enviar', async () => {
    const store = new AttachmentsStore();
    const up = uploader();
    expect(await store.addBytes(up, 's1', 'a.png', PNG)).toBe(true);
    expect(await store.addPath(up, 's1', '/tmp/b.pdf')).toBe(true);
    expect(store.ready('s1')).toEqual(['att-1', 'att-2']);
    expect(store.list('s1').map((p) => p.name)).toEqual(['a.png', 'b.pdf']);
    expect(store.list('s2')).toEqual([]);
    expect(store.uploading('s1')).toBe(false);
    store.consumed('s1');
    expect(store.list('s1')).toEqual([]);
    expect(up.removed).toEqual([]);
  });

  it('mientras sube no hay id listo y se puede enviar solo al terminar', async () => {
    const store = new AttachmentsStore();
    let finish: (a: Attachment) => void = () => undefined;
    const up = uploader({ addBytes: () => new Promise((r) => { finish = r; }) });
    const pending = store.addBytes(up, 's1', 'a.png', PNG);
    expect(store.uploading('s1')).toBe(true);
    expect(store.ready('s1')).toEqual([]);
    finish({ id: 'x', name: 'a.png', bytes: 10, media_type: 'image/png' });
    await pending;
    expect(store.uploading('s1')).toBe(false);
    expect(store.ready('s1')).toEqual(['x']);
  });

  it('un formato inválido o un fallo de subida dejan el motivo y no bloquean', async () => {
    const store = new AttachmentsStore();
    const up = uploader({ addBytes: async () => { throw new Error('servicio lleno'); } });
    expect(await store.addBytes(up, 's1', 'nota.txt', new TextEncoder().encode('hola'))).toBe(false);
    expect(store.list('s1')[0]).toMatchObject({ status: 'error', error: expect.stringMatching(/no es una imagen/) });
    expect(await store.addBytes(up, 's1', 'a.png', PNG)).toBe(false);
    expect(store.list('s1')[1].error).toBe('servicio lleno');
    expect(await store.addPath(up, 's1', '/tmp/x.exe')).toBe(false);
    expect(store.ready('s1')).toEqual([]);
    expect(store.uploading('s1')).toBe(false);
    store.dismiss('s1', store.list('s1')[0].key);
    expect(store.list('s1')).toHaveLength(2);
  });

  it('quitar un adjunto lo libera en el servicio; uno con error solo se descarta', async () => {
    const store = new AttachmentsStore();
    const up = uploader();
    await store.addBytes(up, 's1', 'a.png', PNG);
    await store.remove(up, 's1', store.list('s1')[0].key);
    expect(up.removed).toEqual(['att-1']);
    expect(store.list('s1')).toEqual([]);
    await store.remove(up, 's1', 'no-existe');
    const failing = uploader({ remove: async () => { throw new Error('ya no existe'); } });
    await store.addBytes(failing, 's1', 'b.png', PNG);
    await expect(store.remove(failing, 's1', store.list('s1')[0].key)).resolves.toBeUndefined();
  });

  it('admite como máximo MAX_PENDING por mensaje', async () => {
    const store = new AttachmentsStore();
    const up = uploader();
    for (let i = 0; i < MAX_PENDING; i++) await store.addBytes(up, 's1', `a${i}.png`, PNG);
    expect(await store.addBytes(up, 's1', 'extra.png', PNG)).toBe(false);
    expect(store.list('s1').at(-1)?.error).toMatch(/máximo 8/);
  });
});

describe('vista previa', () => {
  afterEach(() => vi.restoreAllMocks());

  it('una imagen tiene URL de vista previa que se libera al quitarla', async () => {
    const create = vi.fn(() => 'blob:prev');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const store = new AttachmentsStore();
    const up = uploader();
    await store.addBytes(up, 's1', 'a.png', PNG, new Blob([PNG]));
    expect(store.list('s1')[0].preview).toBe('blob:prev');
    await store.remove(up, 's1', store.list('s1')[0].key);
    expect(revoke).toHaveBeenCalledWith('blob:prev');
    await store.addBytes(up, 's1', 'b.png', PNG, new Blob([PNG]));
    store.consumed('s1');
    expect(revoke).toHaveBeenCalledTimes(2);
    await store.addBytes(up, 's1', 'doc.pdf', PDF, new Blob([PDF]));
    expect(store.list('s1')[0].preview).toBeNull();
  });
});

describe('subida según el cliente', () => {
  it('los bytes van por uploadBytes; las rutas y los ids, por sus comandos', async () => {
    const call = vi.fn(async (cmd: string) => ({ id: 'a', name: 'n', bytes: 1, media_type: 'image/png', cmd }));
    const uploadBytes = vi.fn(async () => ({ id: 'b', name: 'foto.png', bytes: PNG.length, media_type: 'image/png' }));
    const up = createUploader({ kind: 'mock', start: async () => () => undefined, call, uploadBytes } as never);
    expect((await up.addBytes('foto.png', PNG)).id).toBe('b');
    expect(uploadBytes).toHaveBeenCalledWith('foto.png', PNG);
    await up.addPath('/tmp/a.png');
    expect(call).toHaveBeenLastCalledWith('attachment_add_path', { path: '/tmp/a.png' });
    await up.remove('x');
    expect(call).toHaveBeenLastCalledWith('attachment_remove', { id: 'x' });
  });
});
