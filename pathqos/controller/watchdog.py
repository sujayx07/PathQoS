"""C6 Watchdog: a separate process. If the controller's heartbeat goes stale it applies the
known-safe configuration, logs the recovery, and (optionally) restarts the controller.

Usage: python -m pathqos.controller.watchdog [--restart]
"""
from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time

from ..config import ROOT, RUN_DIR, load_config
from ..netbed import topology
from .enforcer import Enforcer
from .events import EventLog

STATUS = RUN_DIR / "watchdog.json"


def _write_status(**kw):
    RUN_DIR.mkdir(parents=True, exist_ok=True)
    tmp = RUN_DIR / "watchdog.tmp"
    tmp.write_text(json.dumps({"ts": time.time(), "pid": os.getpid(), **kw}))
    os.replace(tmp, STATUS)


def read_heartbeat() -> dict | None:
    try:
        return json.loads((RUN_DIR / "heartbeat").read_text())
    except (OSError, json.JSONDecodeError):
        return None


def restore_safe(cfg, events: EventLog, stale_s: float, hb: dict | None) -> dict:
    t0 = time.time()
    enf = Enforcer(cfg)
    plan = enf.safe_plan()
    enf.install_nft()
    enf.apply(plan, force=True)
    ok, problems = enf.readback(plan)
    detail = {"heartbeat_age_s": round(stale_s, 2), "timeout_s": cfg.watchdog_timeout_s,
              "dead_pid": hb.get("pid") if hb else None, "safe_plan": plan, "readback_ok": ok,
              "problems": problems, "restore_ms": round((time.time() - t0) * 1000, 1)}
    events.add("watchdog.restored", "watchdog", detail)
    return detail


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--restart", action="store_true", help="restart the controller daemon after a restore")
    ap.add_argument("--interval", type=float, default=0.25)
    a = ap.parse_args(argv)
    cfg = load_config()
    events = EventLog()
    events.add("watchdog.started", "watchdog", {"timeout_s": cfg.watchdog_timeout_s, "pid": os.getpid()})
    tripped = False
    stop = {"flag": False}
    signal.signal(signal.SIGTERM, lambda *_: stop.update(flag=True))
    last_restore = None
    while not stop["flag"]:
        hb = read_heartbeat()
        age = time.time() - hb["ts"] if hb else None
        healthy = age is not None and age <= cfg.watchdog_timeout_s
        if healthy:
            tripped = False
        elif hb and not tripped and topology.exists():
            tripped = True
            events.add("watchdog.triggered", "watchdog", {"heartbeat_age_s": round(age, 2), "pid": hb.get("pid")})
            last_restore = restore_safe(cfg, events, age, hb)
            if a.restart:
                time.sleep(1.0)
                subprocess.Popen([sys.executable, "-m", "pathqos.controller.daemon", "--resume"], cwd=str(ROOT),
                                 stdout=open(RUN_DIR / "daemon.log", "a"), stderr=subprocess.STDOUT,
                                 start_new_session=True)
                events.add("watchdog.restarted_controller", "watchdog", {})
        _write_status(healthy=healthy, heartbeat_age_s=None if age is None else round(age, 2),
                      timeout_s=cfg.watchdog_timeout_s, tripped=tripped, last_restore=last_restore)
        time.sleep(a.interval)
    events.add("watchdog.stopped", "watchdog", {})


if __name__ == "__main__":
    main()
