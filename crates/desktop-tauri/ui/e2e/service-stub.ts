import type { Page } from '@playwright/test';
import { DEFAULT_STUB_SEED, createServiceStub, type StubSeed } from '../src/mocks/service-stub.ts';

/** Plan propio de una sesión: se añade a los paneles de su `sessions_snapshot`. */
export interface OwnPlan {
  session: string;
  markdown: string;
  path?: string | null;
}

export interface StubOptions {
  seed?: StubSeed;
  ownPlan?: OwnPlan;
  /** Respuestas de error para `session_command` según el tipo de orden (se consumen una a una). */
  commandErrors?: Record<string, { code: string; message: string }>;
}

/** Estado del servicio simulado dentro de la página (`window.__svc`). */
export interface PageStub {
  state: { revision: string; saves: number; startupApplies: number };
}

/**
 * Sustituye en la página los comandos que el servidor simulado no implementa (ajustes, verificación de la
 * instalación) por `createServiceStub`, y añade el plan propio de una sesión a su snapshot. Los demás comandos
 * siguen siendo del servidor simulado. Se llama una vez cargada la app.
 *
 * @param page página abierta con `openApp`.
 * @param options semilla del servicio, plan propio y errores guionados.
 */
export async function installServiceStub(page: Page, options: StubOptions = {}): Promise<void> {
  const seed = options.seed ?? DEFAULT_STUB_SEED;
  await page.evaluate(`(() => {
    const create = ${createServiceStub.toString()};
    const svc = create(${JSON.stringify(seed)});
    const own = ${JSON.stringify(options.ownPlan ?? null)};
    const errors = ${JSON.stringify(options.commandErrors ?? {})};
    const ipc = window.__mockIpc;
    const original = ipc.call.bind(ipc);
    ipc.call = async (cmd, ...args) => {
      const handler = svc.handlers[cmd];
      if (handler) { ipc.calls.push({ cmd, args: args[0] }); return handler(args[0] ?? {}); }
      if (cmd === 'session_command') {
        const type = args[0] && args[0].command && args[0].command.type;
        if (errors[type]) { const e = errors[type]; delete errors[type]; ipc.calls.push({ cmd, args: args[0] }); throw e; }
      }
      const result = await original(cmd, ...args);
      if (cmd === 'sessions_snapshot' && own && args[0] && args[0].session === own.session) {
        return { ...result, panels: { ...(result.panels || {}), plan_markdown: own.markdown, plan_path: own.path || null } };
      }
      return result;
    };
    window.__svc = svc;
  })()`);
}

/** Órdenes de sesión que recibió el servidor simulado, en orden (`load_plan`, `implement_plan`...). */
export async function sessionCommands(page: Page): Promise<{ type: string; data: Record<string, unknown> }[]> {
  return page.evaluate(() => {
    const calls = (window as unknown as { __mockIpc: { calls: { cmd: string; args: { command?: { type: string; data: Record<string, unknown> } } }[] } }).__mockIpc.calls;
    return calls.filter((c) => c.cmd === 'session_command' && c.args.command).map((c) => c.args.command as { type: string; data: Record<string, unknown> });
  });
}

/** Argumentos de las llamadas de un comando, en orden. */
export async function callsOf(page: Page, cmd: string): Promise<Record<string, unknown>[]> {
  return page.evaluate((name) => {
    const calls = (window as unknown as { __mockIpc: { calls: { cmd: string; args: Record<string, unknown> }[] } }).__mockIpc.calls;
    return calls.filter((c) => c.cmd === name).map((c) => c.args ?? {});
  }, cmd);
}

/** Cambia un ajuste «desde fuera» (otra edición del archivo): cambia la revisión del perfil. */
export async function externalEdit(page: Page, section: string, key: string, value: string): Promise<void> {
  await page.evaluate(([s, k, v]) => (window as unknown as { __svc: { externalEdit(a: string, b: string, c: string): void } }).__svc.externalEdit(s, k, v), [section, key, value]);
}

/** Contadores del servicio simulado. */
export async function stubState(page: Page): Promise<PageStub['state']> {
  return page.evaluate(() => ({ ...(window as unknown as { __svc: PageStub }).__svc.state }));
}
