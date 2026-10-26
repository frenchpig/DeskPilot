#!/usr/bin/env python3
"""Instala, autoriza, ejecuta y revoca un plugin mediante la ventana real."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
from desktop_interactions import invoke, wait, nonempty
from sessions_e2e import Service


def window(binaries, service, steps, safe=False):
    script = service.root / "steps.json"
    script.write_text(json.dumps(steps))
    command = [str(binaries / "agent-team-desktop"), "--software", "--config",
               str(service.profile), "--test-ui", str(script)]
    if safe:
        command.append("--safe-mode")
    result = subprocess.run(command, env=service.env, cwd=service.root,
                            capture_output=True, text=True, timeout=90)
    if result.returncode:
        raise AssertionError(result.stderr[-5000:])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    args = parser.parse_args()
    binaries = args.bin_dir.resolve()
    package = Path(__file__).resolve().parent.parent / "plugins/examples/send-message"
    ident = json.loads((package / "plugin.json").read_text())["id"]
    with tempfile.TemporaryDirectory(prefix="agent-team-ui-plugins-") as temporary:
        service = Service(binaries / "agent-team-claude", Path(temporary))
        service.cli("start")
        try:
            session = service.command("create", {"agent": "claude", "cwd": str(service.root),
                                      "config": str(service.profile), "resume": None})["ok"]["session"]
            window(binaries, service, [
                wait("has-session", True), invoke("install-plugin", str(package)),
                wait("error", f"{ident} instalado y deshabilitado. Revisa sus capacidades antes de habilitarlo."),
                nonempty("plugins"), invoke("manage-plugin", ident, True),
                wait("error", "Preferencia guardada. Reinicia la ventana para aplicar el cambio; las sesiones siguen en el servicio."),
            ], safe=True)
            window(binaries, service, [
                wait("can-send", True), nonempty("plugin-0-title"),
                invoke("plugin-action", ident, "review"),
                wait("plugin-0-title", "Revisión preparada"),
                invoke("manage-plugin", ident, False),
                wait("error", "Preferencia guardada. Reinicia la ventana para aplicar el cambio; las sesiones siguen en el servicio."),
                invoke("plugin-action", ident, "review"), invoke("plugin-action", ident, "review"),
                invoke("remove-plugin", ident),
                wait("error", "Plugin retirado; su almacenamiento privado se conserva."),
                wait("plugins", {"rows": 0}),
            ])
            entries = service.snapshot(session)["history"]["entries"]
            assert sum(entry["item"].get("User") ==
                       "Revisa los cambios actuales y señala errores o riesgos con evidencia."
                       for entry in entries) == 1, "la acción debe ejecutarse una vez; revocar impide nuevos envíos"
            print("PASS: GUI instala, habilita, ejecuta WASM, revoca inmediatamente y retira el paquete")
        finally:
            service.cli("stop")


if __name__ == "__main__":
    main()
