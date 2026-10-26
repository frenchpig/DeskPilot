import { AGENT_USAGE, makeSnapshot, MOCK_NOW, PROJECTS, STREAM_SCRIPT } from '../mocks/fixtures.ts';
import { startStream } from '../mocks/stream.ts';
import type { ChatEntry, ChatItem, Interaction, ProjectNode, SessionSnapshot } from './types.ts';

export type View = 'chat' | 'usage' | 'appearance';
export type StreamMode = 'live' | 'frozen' | 'off';

const VIEWS: readonly View[] = ['chat', 'usage', 'appearance'];
/** Punto del guion donde se congela el streaming en las capturas: incluye lista, código cerrado y tabla. */
const FROZEN_MARKER = 'Los tres comparten';
const REPLY_DELAY_MS = 350;
const LOOP_PAUSE_MS = 4000;

/** Opciones de la maqueta, leídas de la URL para que las capturas sean deterministas. */
export interface DemoOptions {
  stream: StreamMode;
  history: number;
  questionFirst: boolean;
  view: View;
  palette: boolean;
}

/**
 * Lee las opciones de demo de una cadena de consulta.
 *
 * @param search cadena de consulta (`?stream=frozen&history=10000`).
 * @returns opciones con valores por defecto para lo ausente o inválido.
 */
export function parseDemo(search: string): DemoOptions {
  const p = new URLSearchParams(search);
  const stream = p.get('stream');
  const view = p.get('view');
  const rawHistory = p.get('history');
  const history = rawHistory === null || rawHistory.trim() === '' ? Number.NaN : Number(rawHistory);
  return {
    stream: stream === 'frozen' || stream === 'off' ? stream : 'live',
    history: Number.isInteger(history) && history >= 0 && history <= 50_000 ? history : 120,
    questionFirst: p.get('q') === '1',
    view: VIEWS.includes(view as View) ? (view as View) : 'chat',
    palette: p.get('palette') === '1',
  };
}

/** Estado de la maqueta: sesión visible, streaming simulado, vista y paleta. */
class AppState {
  projects: ProjectNode[] = PROJECTS;
  /** Uso por agente y «ahora» de la maqueta; en producción llegan del servicio (`usage_get`). */
  agentUsage = AGENT_USAGE;
  now = MOCK_NOW;
  snapshot = $state.raw<SessionSnapshot>(makeSnapshot());
  entries = $state.raw<ChatEntry[]>([]);
  interactions = $state.raw<Interaction[]>([]);
  streaming = $state('');
  view = $state<View>('chat');
  paletteOpen = $state(false);
  activeSession = $state('s1');
  openTabs = $state<string[]>(['s1', 's3', 's2']);
  sideOpen = $state(true);
  demo = $state<DemoOptions>(parseDemo(''));

  busy = $derived(this.streaming.length > 0);

  private cancelStream: (() => void) | null = null;
  private loopTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Carga la sesión de ejemplo según las opciones de demo y arranca el streaming.
   *
   * @param search cadena de consulta de la URL.
   */
  init(search: string): void {
    this.demo = parseDemo(search);
    this.reset();
  }

  /** Vuelve al estado inicial de la demo (también lo usa la paleta). */
  reset(): void {
    this.cancelStream?.();
    clearTimeout(this.loopTimer);
    const snap = makeSnapshot({ history: this.demo.history, questionFirst: this.demo.questionFirst });
    this.snapshot = snap;
    this.entries = snap.history.entries;
    this.interactions = snap.interactions;
    this.view = this.demo.view;
    this.paletteOpen = this.demo.palette;
    this.streaming = '';
    if (this.demo.stream === 'frozen') this.streaming = STREAM_SCRIPT.slice(0, STREAM_SCRIPT.indexOf(FROZEN_MARKER));
    else if (this.demo.stream === 'live') this.runStream();
  }

  /** Cambia la sesión visible y su pestaña. */
  openSession(id: string): void {
    if (!this.openTabs.includes(id)) this.openTabs = [...this.openTabs, id];
    this.activeSession = id;
  }

  closeTab(id: string): void {
    this.openTabs = this.openTabs.filter((t) => t !== id);
    if (this.activeSession === id) this.activeSession = this.openTabs[0] ?? 's1';
  }

  /**
   * Añade un mensaje del usuario y responde con el guion simulado.
   *
   * @param text mensaje; las cadenas vacías se ignoran.
   */
  send(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.append({ User: clean });
    this.cancelStream?.();
    this.loopTimer = setTimeout(() => this.runStream(), REPLY_DELAY_MS);
  }

  /** Interrumpe el streaming en curso conservando lo emitido como nota. */
  interrupt(): void {
    this.cancelStream?.();
    clearTimeout(this.loopTimer);
    if (this.streaming) this.append({ Assistant: this.streaming });
    this.streaming = '';
  }

  /**
   * Resuelve (descarta) la interacción pendiente por id y deja constancia en el chat.
   *
   * @param id identificador de la interacción.
   * @param note texto de la nota que se añade a la conversación (opcional).
   */
  resolve(id: string, note?: string): void {
    this.interactions = this.interactions.filter((i) => i.id !== id);
    if (note) this.append({ Note: note });
  }

  private append(item: ChatItem): void {
    const last = this.entries.at(-1)?.sequence ?? 0;
    this.entries = [...this.entries, { sequence: last + 1, item }];
  }

  private runStream(): void {
    this.streaming = '';
    this.cancelStream = startStream({
      script: STREAM_SCRIPT,
      onDelta: (text) => { this.streaming = text; },
      onDone: (text) => {
        this.append({ Assistant: text });
        this.streaming = '';
        if (this.demo.stream === 'live') this.loopTimer = setTimeout(() => this.runStream(), LOOP_PAUSE_MS);
      },
    });
  }
}

export const app = new AppState();
