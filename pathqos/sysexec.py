"""Restricted command adapter: the only place PathQoS executes system commands.

Commands are argv lists (never shell strings), the program must be on an allow-list,
and a namespace, if given, must be one of the testbed namespaces.
"""
from __future__ import annotations

import collections
import shutil
import subprocess
import sys
import threading
import time

from .config import NAMESPACES

ALLOWED = {"ip", "tc", "nft", "conntrack", "ethtool", "sysctl", "iperf3", "modprobe", "uname", "pkill"}
ALLOWED_PY = {sys.executable}

_log = collections.deque(maxlen=400)
_lock = threading.Lock()


class CommandError(RuntimeError):
    def __init__(self, argv, rc, out, err):
        super().__init__(f"{' '.join(argv)} -> rc={rc}: {err.strip()[:300]}")
        self.argv, self.rc, self.out, self.err = argv, rc, out, err


def _check(argv: list[str], ns: str | None) -> list[str]:
    if not argv or not all(isinstance(a, str) for a in argv):
        raise ValueError("argv must be a non-empty list of strings")
    if argv[0] not in ALLOWED and argv[0] not in ALLOWED_PY:
        raise PermissionError(f"command not allowed: {argv[0]}")
    if any(c in a for a in argv for c in ("\n", "\x00")):
        raise ValueError("control characters in argument")
    if ns is not None:
        if ns not in NAMESPACES:
            raise PermissionError(f"namespace not allowed: {ns}")
        argv = ["ip", "netns", "exec", ns] + argv
    return argv


def run(argv: list[str], ns: str | None = None, check: bool = True, timeout: float = 15.0,
        quiet: bool = False, stdin: str | None = None) -> subprocess.CompletedProcess:
    full = _check(argv, ns)
    t0 = time.time()
    p = subprocess.run(full, capture_output=True, text=True, timeout=timeout, input=stdin)
    if not quiet:
        with _lock:
            _log.append({"t": t0, "ns": ns, "argv": argv, "rc": p.returncode,
                         "ms": round((time.time() - t0) * 1000, 1), "err": p.stderr.strip()[:300]})
    if check and p.returncode != 0:
        raise CommandError(full, p.returncode, p.stdout, p.stderr)
    return p


def popen(argv: list[str], ns: str | None = None, **kw) -> subprocess.Popen:
    full = _check(argv, ns)
    with _lock:
        _log.append({"t": time.time(), "ns": ns, "argv": argv, "rc": None, "ms": 0, "err": "spawned"})
    return subprocess.Popen(full, **kw)


def recent(n: int = 100) -> list[dict]:
    with _lock:
        return list(_log)[-n:]


def which(cmd: str) -> str | None:
    return shutil.which(cmd)
