#!/usr/bin/env python3
"""Edita un equipo y aprueba una misión desde controles reales del escritorio."""
import argparse
from pathlib import Path
import tempfile
from desktop_interactions import invoke, wait, set_value, nonempty
from desktop_plugins import window
from sessions_e2e import Service


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    args = parser.parse_args()
    binaries = args.bin_dir.resolve()
    with tempfile.TemporaryDirectory(prefix="agent-team-ui-missions-") as temporary:
        root = Path(temporary)
        service = Service(binaries / "agent-team-claude", root)
        config = root / "config/agent-team-claude/config.toml"
        config.parent.mkdir(parents=True)
        config.write_text(service.profile.read_text())
        service.cli("start")
        try:
            steps = [set_value("mission-team", "gui-test"), set_value("team-name", "Equipo GUI")]
            for index, provider in enumerate(("claude", "codex", "cursor")):
                project = root / provider
                project.mkdir()
                steps.extend([set_value("member-id", ("a", "b", "c")[index]),
                              set_value("member-name", provider), set_value("member-path", str(project)),
                              set_value("member-provider", provider), set_value("member-model", "test"),
                              invoke("mission-action", "team-member", "")])
            steps.extend([invoke("mission-action", "team-save", ""),
                          set_value("mission-provider", "claude"), set_value("mission-model", "test"),
                          set_value("mission-text", "Integrar y verificar los tres proyectos"),
                          invoke("mission-action", "start", ""), wait("mission-approval", True),
                          nonempty("mission-tasks"), invoke("mission-action", "approve", ""),
                          wait("mission-approval", False), wait("mission-active", False),
                          nonempty("mission-detail"), wait("error", "")])
            window(binaries, service, steps, safe=True)
            for provider in ("claude", "codex", "cursor"):
                assert (root / provider / "result.txt").read_text() == "implementado y probado\n"
            print("PASS: GUI edita equipo, inicia y aprueba misión, ejecuta tres proveedores y muestra el cierre")
        finally:
            service.cli("stop")


if __name__ == "__main__":
    main()
