/** Dictado local: graba, transcribe con el motor del escritorio y entrega el texto al compositor. */

import { palette, rt } from '../../../lib/stores/index.ts';
import { startRecording, type Recording } from './recorder.ts';
import { encodeWav, toBase64 } from './wav.ts';

export type DictationState = 'idle' | 'starting' | 'installing' | 'recording' | 'transcribing';

/** Duración máxima de un dictado; el motor rechaza audios más largos. */
const MAX_RECORDING_MS = 115_000;

class Dictation {
  state = $state<DictationState>('idle');
  private recording: Recording | null = null;
  private limit: ReturnType<typeof setTimeout> | null = null;
  private deliver: ((spoken: string) => void) | null = null;
  /** Cambia con cada inicio o cancelación: una operación asíncrona de otra época ya no manda. */
  private epoch = 0;

  /**
   * Un clic: empieza a grabar; otro clic: detiene, transcribe y entrega el texto.
   * Si el motor no está descargado, lo descarga y pide volver a pulsar.
   * @param deliver recibe el texto transcrito (solo si no está vacío).
   */
  async toggle(deliver: (spoken: string) => void): Promise<void> {
    if (this.state === 'recording') return this.finish();
    if (this.state !== 'idle') return;
    this.state = 'starting';
    this.deliver = deliver;
    const mine = ++this.epoch;
    try {
      const status = await rt().ipc.call('dictation_status');
      if (mine !== this.epoch) return;
      if (status === 'unsupported') await rt().ipc.call('dictation_open');
      else if (status === 'missing') await this.install();
      else await this.begin(mine);
      if (this.state === 'starting' && mine === this.epoch) this.reset();
    } catch (e) {
      if (mine === this.epoch) this.reset();
      palette.say(e instanceof Error ? e.message : 'El dictado falló.');
    }
  }

  /** Descarta una grabación o transcripción en curso (cambio de sesión, cierre del compositor). */
  cancel(): void {
    this.epoch++;
    this.recording?.cancel();
    if (this.state !== 'installing') this.reset();
  }

  /** La descarga no se cancela: mientras dura, el estado sigue en `installing` y bloquea otro intento. */
  private async install(): Promise<void> {
    this.state = 'installing';
    palette.say('Descargando el motor de dictado (unos 200 MB, una sola vez)…');
    try {
      await rt().ipc.call('dictation_install');
    } finally {
      this.reset();
    }
    palette.say('Motor de dictado listo: pulsa el micrófono para dictar.');
  }

  private async begin(mine: number): Promise<void> {
    const recording = await startRecording();
    if (mine !== this.epoch) return recording.cancel();
    this.recording = recording;
    this.state = 'recording';
    this.limit = setTimeout(() => void this.finish(), MAX_RECORDING_MS);
    palette.say('Escuchando… pulsa de nuevo el micrófono para terminar.');
  }

  private async finish(): Promise<void> {
    const recording = this.recording;
    const deliver = this.deliver;
    const mine = ++this.epoch;
    if (this.limit) clearTimeout(this.limit);
    this.limit = null;
    this.recording = null;
    this.state = 'transcribing';
    try {
      const samples = await recording?.stop();
      if (mine !== this.epoch) return;
      if (!samples || samples.length === 0) return palette.say('No se oyó nada.');
      const spoken = await rt().ipc.call('dictation_transcribe', { wav_b64: toBase64(encodeWav(samples)) });
      if (mine !== this.epoch) return;
      if (spoken === '') palette.say('No se entendió ninguna palabra.');
      else deliver?.(spoken);
    } catch (e) {
      if (mine === this.epoch) palette.say(e instanceof Error ? e.message : 'No se pudo transcribir el audio.');
    } finally {
      if (mine === this.epoch) this.reset();
    }
  }

  private reset(): void {
    if (this.limit) clearTimeout(this.limit);
    this.limit = null;
    this.recording = null;
    this.deliver = null;
    this.state = 'idle';
  }
}

export const dictation = new Dictation();
