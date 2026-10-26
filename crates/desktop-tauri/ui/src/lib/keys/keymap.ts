/** Mapa de atajos validado. Port de `Keymap` (`src/keys.rs:166-232`). */
import { CMD_NAMES, DEFAULT_KEYS, type CmdName, type KeysCfg } from './config.ts';
import { KeySpec, MOD_ALL, MOD_SHIFT, type KeyEventLike } from './spec.ts';

export class Keymap {
  private constructor(
    private readonly binds: readonly (readonly [CmdName, KeySpec])[],
    private readonly goto: KeySpec,
  ) {}

  /**
   * Arma el mapa desde el config y valida que no haya atajos repetidos.
   *
   * @param cfg sección `[keys]`.
   * @returns el mapa.
   * @throws Error con el primer problema, con el nombre del campo (`keys.quit: ...`).
   */
  static fromCfg(cfg: KeysCfg): Keymap {
    const binds: [CmdName, KeySpec][] = [];
    for (const name of CMD_NAMES) {
      let spec: KeySpec;
      try {
        spec = KeySpec.parse(cfg[name]);
      } catch (e) {
        throw new Error(`keys.${name}: ${(e as Error).message}`);
      }
      const taken = binds.find(([, s]) => s.equals(spec));
      if (taken) throw new Error(`keys.${name} y keys.${taken[0]} usan el mismo atajo (${spec.label()})`);
      binds.push([name, spec]);
    }
    let goto: KeySpec;
    try {
      goto = KeySpec.parse(`${cfg.goto_tab_modifier}+1`);
    } catch (e) {
      throw new Error(`keys.goto_tab_modifier: ${(e as Error).message}`);
    }
    return new Keymap(binds, goto);
  }

  /** Mapa con los atajos por defecto (siempre válido). */
  static defaults(): Keymap {
    return Keymap.fromCfg(DEFAULT_KEYS);
  }

  /**
   * Comando asociado a la tecla. Gana el atajo con los mismos modificadores exactos,
   * así `Shift+F5` no cae en el de `F5` cuando ambos están asignados.
   *
   * @param key evento de teclado.
   * @returns nombre del comando, o `null`.
   */
  cmd(key: KeyEventLike): CmdName | null {
    const exact = this.binds.find(([, s]) => s.matches(key) && s.mods === key.mods);
    return (exact ?? this.binds.find(([, s]) => s.matches(key)))?.[0] ?? null;
  }

  /**
   * Pestaña (0-8) si la tecla es el modificador de ir-a-pestaña más un dígito.
   *
   * @param key evento de teclado.
   */
  gotoTab(key: KeyEventLike): number | null {
    const mask = MOD_ALL & ~MOD_SHIFT;
    return /^[1-9]$/.test(key.code) && (key.mods & mask) === this.goto.mods ? Number(key.code) - 1 : null;
  }

  /** Texto del atajo de un comando (`Ctrl+W`). */
  label(cmd: CmdName): string {
    return this.binds.find(([c]) => c === cmd)?.[1].label() ?? '';
  }

  /** Texto del modificador de ir-a-pestaña, p. ej. `Alt+1..9`. */
  gotoLabel(): string {
    return this.goto.label().replace('1', '1..9');
  }
}
