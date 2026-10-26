#!/usr/bin/env python3
"""Verifica nombres, roles y acciones AT-SPI en buses privados, sin tocar el lector del usuario."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from sessions_e2e import Service


class DefunctObject(Exception):
    """El nodo fue retirado mientras cambiaba la vista."""


def bus(address, destination, path, interface, method, signature="", *args):
    command = ["busctl", f"--address={address}", "--json=short", "call",
               destination, path, interface, method]
    if signature:
        command.extend([signature, *args])
    result = subprocess.run(command, capture_output=True, text=True, timeout=5)
    if result.returncode:
        if result.stderr.strip() == f"Call failed: {path}" or "UnknownObject" in result.stderr:
            raise DefunctObject(path)
        raise RuntimeError(result.stderr)
    if not result.stdout.strip():
        return None
    return json.loads(result.stdout)["data"][0]


def tree(address):
    accessible = "org.a11y.atspi.Accessible"
    pending = bus(address, "org.a11y.atspi.Registry", "/org/a11y/atspi/accessible/root", accessible, "GetChildren")
    seen = set()
    nodes = []
    while pending and len(seen) < 2000:
        destination, path = pending.pop()
        if (destination, path) in seen:
            continue
        seen.add((destination, path))
        try:
            name = bus(address, destination, path, "org.freedesktop.DBus.Properties", "Get",
                       "ss", accessible, "Name")
            role = bus(address, destination, path, accessible, "GetRole")
            children = bus(address, destination, path, accessible, "GetChildren")
        except DefunctObject:
            continue
        if isinstance(name, dict):
            name = name["data"]
        nodes.append((name, role, destination, path))
        pending.extend(children)
    return nodes


def main():
    if os.environ.get("AGENT_TEAM_A11Y_TEST") != "private":
        with tempfile.TemporaryDirectory(prefix="agent-team-a11y-bus-") as temporary:
            result = subprocess.run(["dbus-run-session", "--", sys.executable, __file__, *sys.argv[1:]],
                                    env=dict(os.environ, AGENT_TEAM_A11Y_TEST="private",
                                             HOME=temporary, XDG_CONFIG_HOME=temporary,
                                             XDG_CACHE_HOME=temporary, GSETTINGS_BACKEND="memory"))
        raise SystemExit(result.returncode)
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    args = parser.parse_args()
    binaries = args.bin_dir.resolve()
    session = os.environ["DBUS_SESSION_BUS_ADDRESS"]
    bus(session, "org.a11y.Bus", "/org/a11y/bus", "org.freedesktop.DBus.Properties",
        "Set", "ssv", "org.a11y.Status", "IsEnabled", "b", "true")
    a11y = subprocess.Popen(["dbus-daemon", "--config-file=/usr/share/defaults/at-spi2/accessibility.conf",
                             "--nofork", "--print-address=1"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    address = a11y.stdout.readline().strip()
    if not address:
        raise AssertionError(a11y.stderr.read())
    registry = subprocess.Popen(["/usr/lib/at-spi2-registryd"], env=dict(os.environ, AT_SPI_BUS_ADDRESS=address),
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    gui = None
    with tempfile.TemporaryDirectory(prefix="agent-team-accessibility-") as temporary:
        root = Path(temporary)
        service = Service(binaries / "agent-team-claude", root)
        service.cli("start")
        try:
            service.command("create", {"agent": "claude", "cwd": str(root), "config": str(service.profile), "resume": None})
            gui = subprocess.Popen([str(binaries / "agent-team-desktop"), "--software", "--safe-mode",
                                    "--config", str(service.profile)], cwd=root,
                                   env=dict(service.env, AT_SPI_BUS_ADDRESS=address),
                                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
            deadline = time.monotonic() + 20
            nodes = []
            while time.monotonic() < deadline:
                if gui.poll() is not None:
                    raise AssertionError(gui.stderr.read())
                nodes = tree(address)
                if any(name == "Abrir sesión" for name, *_ in nodes):
                    break
                time.sleep(0.2)
            names = [name for name, *_ in nodes]
            assert len({role for _, role, *_ in nodes}) >= 3, "faltan roles diferenciados"
            for expected in ("Abrir sesión", "Configuración", "Apariencia", "Enviar"):
                assert expected in names, (expected, names)
            assert any(isinstance(name, str) and name.startswith("Mensaje.") for name in names), names
            _, _, destination, path = next(node for node in nodes if node[0] == "Apariencia")
            assert bus(address, destination, path, "org.a11y.atspi.Action", "DoAction", "i", "0") is True
            time.sleep(0.3)
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                if any(name == "Guardar" for name, *_ in tree(address)):
                    print("PASS: AT-SPI real, nombres de controles, compositor accesible y acción de botón")
                    break
                time.sleep(0.1)
            else:
                raise AssertionError("la acción accesible no abrió Apariencia")
        finally:
            if gui is not None and gui.poll() is None:
                gui.terminate()
                gui.wait(timeout=10)
            service.cli("stop")
            registry.terminate()
            registry.wait(timeout=10)
            a11y.terminate()
            a11y.wait(timeout=10)


if __name__ == "__main__":
    main()
