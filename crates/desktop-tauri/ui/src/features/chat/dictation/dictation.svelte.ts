/** Dictado local: graba, transcribe con el motor del escritorio y entrega el texto al compositor. */

import { palette, rt } from '../../../lib/stores/index.ts';
import { startRecording, type Recording } from './recorder.ts';
import { encodeWav, toBase64 } from './wav.ts';

export type DictationState = 'idle' | 'installing' | 'recording' | 'transcribing';

/** Duración máxima de un dictado; el motor rechaza audios más largos. */
const MAX_RECORDING_MS = 115_000;

class Dictation {
  state = $state<DictationState>('idle');
  private recording: Recording | null = null;
  private limit: ReturnType<typeof setTimeout> | null = null;
  private deliver: ((spoken: string) => void) | null = null;

  /**
   * Un clic: empieza a grabar; otro clic: detiene, transcribe y entrega el texto.
   * Si el motor no está descargado, lo descarga y pide volver a pulsar.
   * @param deliver recibe el texto transcrito (solo si no está vacío).
   */
  async toggle(deliver: (spoken: string) => void): Promise<void> {
    if (this.state === 'recording') return this.finish();
    if (this.state !== 'idle') return;
    this.deliver = deliver;
    try {
      const status = await rt().ipc.call('dictation_status');
      if (status === 'unsupported') await rt().ipc.call('dictation_open');
      else if (status === 'missing') await this.install();
      else await this.begin();
    } catch (e) {
      this.reset();
      palette.say(e instanceof Error ? e.message : 'El dictado falló.');
    }
  }

  /** Descarta una grabación en curso (cambio de sesión, cierre del compositor). */
  cancel(): void {
    this.recording?.cancel();
    this.reset();
  }

  private async install(): Promise<void> {
    this.state = 'installing';
    palette.say('Descargando el motor de dictado (unos 200 MB, una sola vez)…');
    await rt().ipc.call('dictation_install');
    this.reset();
    palette.say('Motor de dictado listo: pulsa el micrófono para dictar.');
  }

  private async begin(): Promise<void> {
    this.recording = await startRecording();
    this.state = 'recording';
    this.limit = setTimeout(() => void this.finish().catch(() => this.reset()), MAX_RECORDING_MS);
    palette.say('Escuchando… pulsa de nuevo el micrófono para terminar.');
  }

  private async finish(): Promise<void> {
    const recording = this.recording;
    const deliver = this.deliver;
    if (this.limit) clearTimeout(this.limit);
    this.limit = null;
    this.recording = null;
    this.state = 'transcribing';
    try {
      const samples = await recording?.stop();
      if (!samples || samples.length === 0) return palette.say('No se oyó nada.');
      const spoken = await rt().ipc.call('dictation_transcribe', { wav_b64: toBase64(encodeWav(samples)) });
      if (spoken === '') palette.say('No se entendió ninguna palabra.');
      else deliver?.(spoken);
    } catch (e) {
      palette.say(e instanceof Error ? e.message : 'No se pudo transcribir el audio.');
    } finally {
      this.reset();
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
