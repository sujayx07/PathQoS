"""Dependency checker: reports what the host supports. It never substitutes a missing feature."""
from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys

COMMANDS = {
    "ip": "iproute2", "tc": "iproute2", "nft": "nftables", "conntrack": "conntrack",
    "iperf3": "iperf3", "ethtool": "ethtool",
}
MODULES = ["sch_cake", "sch_htb", "sch_fq_codel", "sch_netem", "sch_tbf", "cls_fw", "nft_ct", "veth"]


def _version(cmd: list[str]) -> str:
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
        return (out.stdout or out.stderr).strip().splitlines()[0]
    except Exception:
        return ""


def _module_status(name: str) -> str:
    if os.path.isdir(f"/sys/module/{name}"):
        return "loaded"
    if os.geteuid() != 0:
        return "requires root to check"
    rc = subprocess.run(["modprobe", name], capture_output=True).returncode
    return "loaded" if rc == 0 else "missing"


def check() -> dict:
    items = []
    for cmd, pkg in COMMANDS.items():
        path = shutil.which(cmd)
        items.append({"name": cmd, "kind": "command", "package": pkg,
                      "status": "available" if path else "missing", "path": path})
    for m in MODULES:
        items.append({"name": m, "kind": "kernel module", "status": _module_status(m)})
    items.append({"name": "root privileges", "kind": "permission",
                  "status": "available" if os.geteuid() == 0 else "requires elevated permissions"})
    ok = all(i["status"] in ("available", "loaded") for i in items)
    return {
        "ok": ok,
        "items": items,
        "system": {
            "kernel": platform.release(),
            "distro": _distro(),
            "python": sys.version.split()[0],
            "iproute2": _version(["tc", "-V"]),
            "nftables": _version(["nft", "-v"]),
            "iperf3": _version(["iperf3", "-v"]),
            "wsl": "microsoft" in platform.release().lower(),
        },
    }


def _distro() -> str:
    try:
        for line in open("/etc/os-release"):
            if line.startswith("PRETTY_NAME="):
                return line.split("=", 1)[1].strip().strip('"')
    except OSError:
        pass
    return platform.system()


if __name__ == "__main__":
    import json
    r = check()
    for i in r["items"]:
        print(f"  {i['status']:<32} {i['kind']:<14} {i['name']}")
    print(json.dumps(r["system"], indent=2))
    sys.exit(0 if r["ok"] else 1)
