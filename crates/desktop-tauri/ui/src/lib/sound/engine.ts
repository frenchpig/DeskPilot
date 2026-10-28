/**
 * Paleta de avisos por Web Audio: sin archivos, volumen bajo, una voz a la vez.
 * Silencio si el interruptor está apagado, `ui.notify=off` o el sistema pide reducir movimiento.
 */

export type SoundVoice = 'ask' | 'fail' | 'done' | 'send' | 'ok';
export type NotifyMode = 'bell' | 'osc9' | 'off';

interface Voice {
  freqs: readonly number[];
  ms: number;
  type: OscillatorType;
  gap: number;
}

const VOICES: Record<SoundVoice, Voice> = {
  ask: { freqs: [520, 660], ms: 90, type: 'triangle', gap: 70 },
  fail: { freqs: [220, 165], ms: 140, type: 'sawtooth', gap: 50 },
  done: { freqs: [392, 523, 659], ms: 80, type: 'sine', gap: 60 },
  send: { freqs: [880], ms: 40, type: 'sine', gap: 0 },
  ok: { freqs: [523, 784], ms: 55, type: 'sine', gap: 45 },
};

/** Volumen lineal 0–1; bajo a propósito (el sistema ya tiene el suyo). */
const GAIN = 0.07;

export interface SoundGate {
  /** Interruptor de Apariencia. */
  enabled: boolean;
  /** Valor de `ui.notify`; `off` manda. */
  notify: NotifyMode;
  /** `prefers-reduced-motion: reduce`. */
  reducedMotion: boolean;
}

/** ¿Esta configuración deja sonar? */
export function soundAllowed(gate: SoundGate): boolean {
  return gate.enabled && gate.notify !== 'off' && !gate.reducedMotion;
}

/**
 * Motor de audio. Las pruebas inyectan un `AudioContext` falso; en la app se crea al primer gesto.
 */
export class SoundEngine {
  enabled = true;
  notify: NotifyMode = 'bell';
  reducedMotion = false;
  /** Última voz disparada (pruebas). */
  last: SoundVoice | null = null;
  private ctx: AudioContext | null = null;
  private factory: (() => AudioContext) | null = null;
  private chain: Promise<void> = Promise.resolve();
  private playing = false;

  /**
   * Conecta el constructor de contexto (real o de prueba).
   *
   * @param factory crea un `AudioContext`; `null` desconecta.
   */
  bind(factory: (() => AudioContext) | null): void {
    this.factory = factory;
    this.ctx = null;
  }

  get allowed(): boolean {
    return soundAllowed({ enabled: this.enabled, notify: this.notify, reducedMotion: this.reducedMotion });
  }

  /** Reanuda el contexto tras un gesto del usuario; sin gesto el navegador bloquea el audio. */
  unlock(): void {
    if (!this.allowed) return;
    const ctx = this.context();
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  }

  /**
   * Encola una voz. Si otra está sonando, espera; si el audio está prohibido, no hace nada.
   *
   * @param voice voz de la paleta.
   */
  play(voice: SoundVoice): void {
    this.last = voice;
    if (!this.allowed) return;
    this.chain = this.chain.then(() => this.emit(voice)).catch(() => undefined);
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (!this.factory) return null;
    try {
      this.ctx = this.factory();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private async emit(voice: SoundVoice): Promise<void> {
    const ctx = this.context();
    if (!ctx || this.playing) return;
    this.playing = true;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      const spec = VOICES[voice];
      const start = ctx.currentTime + 0.01;
      spec.freqs.forEach((freq, i) => {
        const at = start + (i * (spec.ms + spec.gap)) / 1000;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = spec.type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(GAIN, at);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + spec.ms / 1000);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(at);
        osc.stop(at + spec.ms / 1000 + 0.02);
      });
      const total = spec.freqs.length * spec.ms + (spec.freqs.length - 1) * spec.gap + 40;
      await new Promise((resolve) => setTimeout(resolve, total));
    } finally {
      this.playing = false;
    }
  }
}

export const sound = new SoundEngine();
