import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const MARKER = 'ms-playwright';

/**
 * Localiza el Chromium de Playwright aunque `PLAYWRIGHT_BROWSERS_PATH` apunte a una
 * carpeta que no tiene la revisión que pide esta versión de Playwright.
 *
 * @returns ruta del ejecutable, o `undefined` para que Playwright use su resolución normal.
 */
export function chromiumPath(): string | undefined {
  const preferred = chromium.executablePath();
  if (existsSync(preferred)) return undefined;
  const tail = preferred.slice(preferred.indexOf(MARKER) + MARKER.length + 1);
  const roots = [join(homedir(), '.cache', MARKER), join(homedir(), 'AppData', 'Local', MARKER)];
  return roots.map((root) => join(root, tail)).find((candidate) => existsSync(candidate));
}
