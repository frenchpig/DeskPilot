#!/usr/bin/env python3
"""Mide la TUI en reposo con PTY, configuración y estado temporales en Linux."""

import argparse
import fcntl
import hashlib
import json
import os
import platform
import pty
import select
import shutil
import signal
import socket
import struct
import subprocess
import tempfile
import termios
import time
from pathlib import Path


def read_usage(pid):
    """Devuelve segundos de CPU y RSS del proceso; propaga errores de /proc."""
    stat = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    cpu = (int(stat[11]) + int(stat[12])) / os.sysconf("SC_CLK_TCK")
    rss = int(stat[21]) * os.sysconf("SC_PAGE_SIZE")
    return cpu, rss


def drain(master, duration, process):
    """Consume la salida del PTY para que el render no quede bloqueado."""
    deadline = time.monotonic() + duration
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"la TUI terminó durante la medida: {process.returncode}")
        readable, _, _ = select.select([master], [], [], min(0.1, max(0, deadline - time.monotonic())))
        if readable:
            os.read(master, 65536)


def prepare(root, sessions):
    """Prepara dos sesiones simuladas o un selector vacío, sin credenciales."""
    config = root / "config.toml"
    content = '[sync]\non_start = "off"\n'
    if sessions:
        fake = root / "agent"
        shutil.copyfile(Path(__file__).resolve().parent.parent / "tests/fixtures/mission-agent.py", fake)
        fake.chmod(0o700)
        content += f'\n[claude]\nbin = {json.dumps(str(fake))}\nmodel = "test"\n'
        state = root / "state" / "agent-team-claude"
        state.mkdir(parents=True)
        saved = "active = 0\n"
        for index in range(sessions):
            project = root / f"project-{index}"
            project.mkdir()
            saved += (
                f'\n[[session]]\nname = "benchmark-{index}"\n'
                f'project = "Proyecto {index}"\ncwd = {json.dumps(str(project))}\nbackend = "claude"\n'
            )
        (state / "sessions.toml").write_text(saved)
    config.write_text(content)
    return config


def verify_sessions(root, expected):
    """Comprueba por RPC que el escenario abrió las sesiones esperadas en reposo."""
    if not expected:
        return
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(5)
        client.connect(str(root / "state" / "agent-team-claude" / "tui.sock"))
        client.sendall(b'{"id":1,"method":"list_sessions","params":{}}\n')
        response = json.loads(client.makefile().readline())
    sessions = response["result"]["sessions"]
    if len(sessions) != expected or any(session["busy"] for session in sessions):
        raise RuntimeError(f"escenario de sesiones inesperado: {sessions}")


def benchmark(binary, seconds, sessions):
    """Lanza una instancia aislada; retorna medidas y cierra su grupo al salir."""
    checksum = hashlib.sha256(binary.read_bytes()).hexdigest()
    with tempfile.TemporaryDirectory(prefix="atc-benchmark-") as temp:
        root = Path(temp)
        config = prepare(root, sessions)
        env = dict(os.environ, HOME=str(root), XDG_STATE_HOME=str(root / "state"),
                   XDG_CONFIG_HOME=str(root / "config"), CLAUDE_CONFIG_DIR=str(root / "claude"),
                   AGENT_TEAM_SERVICE_DIR=str(root / "service"), TERM="xterm-256color")
        env.pop("AGENT_TEAM_TUI_SOCKET", None)
        env.pop("AGENT_TEAM_MANAGED_MISSION", None)
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
        process = None
        try:
            arguments = [str(binary), "--config", str(config), "--no-motion"]
            if not sessions:
                arguments.append("--no-restore")
            process = subprocess.Popen(
                arguments,
                stdin=slave, stdout=slave, stderr=slave, env=env, start_new_session=True,
            )
            os.close(slave)
            slave = None
            drain(master, 2, process)
            verify_sessions(root, sessions)
            start_cpu, _ = read_usage(process.pid)
            started = time.monotonic()
            drain(master, seconds, process)
            elapsed = time.monotonic() - started
            end_cpu, rss = read_usage(process.pid)
            os.write(master, b"\x1b[21~")
            process.wait(timeout=5)
            if process.returncode != 0:
                raise RuntimeError(f"la TUI terminó con código {process.returncode}")
            if hashlib.sha256(binary.read_bytes()).hexdigest() != checksum:
                raise RuntimeError("el binario cambió durante la medición; repetir con el build terminado")
            return {
                "scenario": f"{sessions} sesiones simuladas en reposo, 120x40, sin movimiento ni sync",
                "excludes": "memoria y CPU de proveedores simulados; solo se mide el proceso TUI",
                "binary": str(binary),
                "sha256": checksum,
                "platform": platform.platform(),
                "seconds": round(elapsed, 3),
                "cpu_one_core_percent": round((end_cpu - start_cpu) / elapsed * 100, 3),
                "rss_mib": round(rss / 1024**2, 3),
                "exit_code": process.returncode,
            }
        finally:
            if process is not None and process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
            if (root / "service" / "service.sock").exists():
                subprocess.run([str(binary), "service", "stop"], env=env,
                               capture_output=True, timeout=10, check=True)
            if slave is not None:
                os.close(slave)
            os.close(master)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--sessions", type=int, choices=(0, 2), default=2)
    args = parser.parse_args()
    if not 1 <= args.seconds <= 300:
        parser.error("--seconds debe estar entre 1 y 300")
    binary = args.binary.resolve(strict=True)
    print(json.dumps(benchmark(binary, args.seconds, args.sessions), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
