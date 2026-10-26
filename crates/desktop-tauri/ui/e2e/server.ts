/**
 * Servidor de vista previa que levantan todas las configuraciones de Playwright. Nunca reutiliza un servidor ya
 * abierto (podría ser de otra rama o de otro proyecto): si el puerto está ocupado, falla. El puerto sale de
 * `PW_PORT` (por defecto el que pasa cada configuración) y `PW_SKIP_BUILD=1` omite la compilación cuando ya hay un
 * `dist/` reciente. Dos suites que compilan a la vez pisarían `dist/`: ejecútalas en serie o con `PW_SKIP_BUILD=1`.
 */
import type { PlaywrightTestConfig } from '@playwright/test';

export interface PreviewServer {
  /** Puerto efectivo. */
  port: number;
  /** `baseURL` de las pruebas. */
  baseURL: string;
  webServer: NonNullable<PlaywrightTestConfig['webServer']>;
}

/**
 * Arma el servidor de vista previa.
 *
 * @param defaultPort puerto cuando `PW_PORT` no está definido.
 * @param cwd carpeta de `ui/` relativa a la configuración que lo pide.
 * @returns puerto, URL base y la entrada `webServer`.
 * @throws Error si `PW_PORT` no es un puerto válido.
 */
export function previewServer(defaultPort: number, cwd: string): PreviewServer {
  const port = Number(process.env.PW_PORT ?? defaultPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error(`PW_PORT inválido: ${process.env.PW_PORT}`);
  const build = process.env.PW_SKIP_BUILD === '1' ? '' : 'pnpm build && ';
  const baseURL = `http://localhost:${port}`;
  return {
    port,
    baseURL,
    webServer: {
      command: `${build}pnpm exec vite preview --port ${port} --strictPort`,
      cwd,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  };
}
