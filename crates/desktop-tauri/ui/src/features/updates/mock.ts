/** Servidor simulado de la auto-actualización: nunca hay versión nueva. Solo se carga con el cliente simulado. */
import type { MockHandler } from '../shell/boot.ts';

export function mockHandlers(): Record<string, MockHandler> {
  return {
    update_check: () => null,
    update_install: () => undefined,
  };
}
