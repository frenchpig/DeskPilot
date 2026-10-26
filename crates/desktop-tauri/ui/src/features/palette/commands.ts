import type { Command } from '../../lib/keys/registry.ts';
import type { MockIpc } from '../../lib/ipc/mock.ts';
import { palette, rt } from '../../lib/stores/index.ts';

/** Paleta: solo el comando de la maqueta que reinicia la conversación de ejemplo. */
export function commands(): Command[] {
  return [
    {
      id: 'demo.reset', title: 'Reiniciar la conversación de ejemplo', group: 'Sesión',
      run: () => {
        const { ipc } = rt();
        if (ipc.kind !== 'mock') return false;
        (ipc as MockIpc).reset();
        palette.say('Conversación de ejemplo reiniciada.');
      },
    },
  ];
}
