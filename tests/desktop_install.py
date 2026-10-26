#!/usr/bin/env python3
"""Verifica instalación, actualización y aislamiento de estado con un HOME temporal."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/release"))
    parser.add_argument("--runtime-lib-dir", type=Path)
    args = parser.parse_args()
    installer = Path(__file__).resolve().parent.parent / "scripts/install_desktop.py"
    with tempfile.TemporaryDirectory(prefix="agent-team-install-test-") as temporary:
        root = Path(temporary)
        previous = root / "previous/agent-team-claude"
        previous.mkdir(parents=True)
        (previous / "projects.toml").write_text("# catálogo anterior\n")
        (previous / "sessions.toml").write_text("# sesiones anteriores: conservar\n")
        prefix = root / "application"
        state = root / "new-state"
        service = root / "new-service"
        reports = root / "verification"
        reports.mkdir()
        digest = hashlib.sha256((args.bin_dir.resolve() / "agent-team-desktop").read_bytes()).hexdigest()
        for name in ("final-gpu-idle.json", "final-gpu-render.json",
                     "final-software-idle.json", "final-plugins-idle.json"):
            (reports / name).write_text(json.dumps({"gui_sha256": digest}))
        env = dict(os.environ, HOME=str(root), XDG_CONFIG_HOME=str(root / "config"),
                   XDG_STATE_HOME=str(previous.parent))
        command = [sys.executable, str(installer), "--prefix", str(prefix),
                   "--bin-dir", str(args.bin_dir.resolve()), "--service-dir", str(service),
                   "--state-home", str(state), "--desktop-id", "agent-team-install-test",
                   "--opengl-driver", "d3d12", "--verification-dir", str(reports)]
        if args.runtime_lib_dir:
            command.extend(["--runtime-lib-dir", str(args.runtime_lib_dir.resolve())])
        subprocess.run(command, env=env, check=True, capture_output=True, text=True)
        imported = state / "agent-team-claude/projects.toml"
        assert imported.read_text() == (previous / "projects.toml").read_text()
        assert imported.stat().st_mode & 0o777 == 0o600
        assert not (state / "agent-team-claude/sessions.toml").exists()
        assert (prefix / "share/doc/agent-team/verification/final-gpu-idle.json").is_file()
        desktop = prefix / "share/applications/agent-team-install-test.desktop"
        subprocess.run(["desktop-file-validate", str(desktop)], check=True, capture_output=True)
        launcher = prefix / "bin/agent-team-desktop-tui"
        assert "export GALLIUM_DRIVER=d3d12" in launcher.read_text()
        subprocess.run([str(launcher), "service", "start"], env=env, check=True, capture_output=True)
        try:
            assert (service / "service.sock").is_socket()
            subprocess.run([str(launcher), "service", "status"], env=env, check=True, capture_output=True)
            assert not (previous / "service/service.sock").exists()
        finally:
            subprocess.run([str(launcher), "service", "stop"], env=env, check=True, capture_output=True)
        imported.write_text("# edición de la instalación nueva\n")
        subprocess.run(command, env=env, check=True, capture_output=True)
        assert imported.read_text() == "# edición de la instalación nueva\n"
        assert (previous / "sessions.toml").read_text() == "# sesiones anteriores: conservar\n"
        assert list((prefix / "bin").glob("agent-team-desktop.*.bak"))
        before = list((prefix / "bin").glob("*.bak"))
        (reports / "final-gpu-idle.json").write_text(json.dumps({"gui_sha256": "otro binario"}))
        invalid = subprocess.run(command, env=env, capture_output=True, text=True)
        assert invalid.returncode != 0 and "informe incompatible" in invalid.stderr
        assert list((prefix / "bin").glob("*.bak")) == before
        print("PASS: lanzadores, menú, servicio aislado, proyectos, actualización respaldada e informes ligados al binario")


if __name__ == "__main__":
    main()
