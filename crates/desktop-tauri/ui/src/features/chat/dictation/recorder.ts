/** Captura del micrófono con `MediaRecorder` y paso a muestras mono de 16 kHz. */

import { SAMPLE_RATE } from './wav.ts';

/** Una grabación en curso. */
export interface Recording {
  /** Detiene la captura y devuelve el audio mono a 16 kHz (vacío si no hubo sonido). */
  stop(): Promise<Float32Array>;
  /** Detiene la captura y descarta el audio. */
  cancel(): void;
}

const CONSTRAINTS: MediaStreamConstraints = {
  audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
};

/**
 * Pide el micrófono y empieza a grabar.
 * @throws Error con mensaje en español si no hay micrófono, se deniega el permiso o el navegador no lo soporta.
 */
export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Este entorno no permite grabar audio.');
  }
  const stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS).catch((e: unknown) => {
    throw new Error(micMessage(e));
  });
  const release = (): void => stream.getTracks().forEach((track) => track.stop());
  let recorder: MediaRecorder;
  const chunks: Blob[] = [];
  let closed: Promise<void>;
  try {
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    closed = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); recorder.onerror = () => resolve(); });
    recorder.start();
  } catch {
    release();
    throw new Error('No se pudo iniciar la grabación.');
  }
  return {
    async stop() {
      if (recorder.state !== 'inactive') recorder.stop();
      await closed;
      release();
      return decode(new Blob(chunks, { type: recorder.mimeType }));
    },
    cancel() {
      recorder.ondataavailable = null;
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    },
  };
}

/** Decodifica la grabación y la deja mono a 16 kHz (el contexto remuestrea al decodificar). */
async function decode(blob: Blob): Promise<Float32Array> {
  if (blob.size === 0) return new Float32Array(0);
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    return mixDown(audio);
  } finally {
    void context.close();
  }
}

/** Promedia los canales en uno solo. */
function mixDown(audio: AudioBuffer): Float32Array {
  const mono = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) mono[i] += data[i] / audio.numberOfChannels;
  }
  return mono;
}

function micMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return 'Permiso de micrófono denegado: habilítalo en la configuración de Windows.';
  if (name === 'NotFoundError') return 'No se encontró ningún micrófono.';
  return 'No se pudo abrir el micrófono.';
}
