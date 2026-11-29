"""Measure fault-injection timings on the real testbed and write results/faults.json.

  bad rate  : shaper set to 3x a 20 Mbps line under load -> verifier detects and restores the snapshot
  watchdog  : controller heartbeat stops -> separate watchdog process applies the safe config

Usage: python -m pathqos.eval.faults [--trials 3]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time

import numpy as np

from ..config import RESULTS_DIR, ROOT, RUN_DIR, load_config
from ..controller.core import Controller
from ..controller.events import EventLog
from ..controller.policy import build_plan
from ..controller.verifier import verified_change
from ..netbed import topology
from ..sysexec import run


def _load(seconds: int) -> subprocess.Popen:
    run(["iperf3", "-s", "-D", "-B", "10.10.3.2", "-p", "443"], ns="pq-server", check=False)
    time.sleep(0.4)
    return subprocess.Popen(["ip", "netns", "exec", "pq-client", "iperf3", "-c", "10.10.3.2", "-p", "443", "-B",
                             "10.10.1.40", "-R", "-P", "4", "-t", str(seconds)], stdout=subprocess.DEVNULL)


def bad_rate_trial(events: EventLog) -> dict:
    cfg = load_config()
    topology.up(cfg)
    topology.set_bottleneck(20, 20, cfg)
    ctl = Controller(cfg, "pathqos", events=events, nominal_dl=100, heartbeat=False)
    ctl.start()
    p = _load(25)
    time.sleep(10)
    good = ctl.enforcer.current
    with ctl.verifying:
        res = verified_change(ctl.enforcer, build_plan("htb", 60, ctl.ul_rate, cfg), events, ctl.samples_since,
                              cfg.verify_window_s, cfg.noise_band_ms, "fault: shaper 60 Mbps on a 20 Mbps line")
    restored_ok = ctl.enforcer.readback(good)[0]
    p.terminate()
    ctl.stop()
    run(["pkill", "-f", "iperf3 -s -D -B"], check=False, quiet=True)
    topology.down()
    rb = next((s for s in res["steps"] if s["step"] == "rolled_back"), None)
    ver = next((s for s in res["steps"] if s["step"] == "verify"), {})
    return {"outcome": res["outcome"], "detect_s": rb["detect_ms"] / 1000 if rb else None,
            "restore_s": rb["restore_ms"] / 1000 if rb else None, "readback_after_restore": restored_ok,
            "pre_p95_ms": ver.get("pre_p95_ms"), "post_p95_ms": ver.get("post_p95_ms")}


def watchdog_trial() -> dict:
    cfg = load_config()
    topology.up(cfg)
    hb = RUN_DIR / "heartbeat"
    RUN_DIR.mkdir(parents=True, exist_ok=True)
    wd = subprocess.Popen([sys.executable, "-m", "pathqos.controller.watchdog"], cwd=str(ROOT))
    time.sleep(1.0)
    hb.write_text(json.dumps({"ts": time.time(), "pid": 999999}))
    t_last = time.time()  # last heartbeat: the "controller" dies right after it
    restored_at = None
    while time.time() - t_last < 15:
        out = run(["tc", "class", "show", "dev", "r-lan"], ns="pq-router", check=False, quiet=True).stdout
        if f"1:1 root rate {int(cfg.safe_rate_mbps)}Mbit" in out:
            restored_at = time.time()
            break
        time.sleep(0.05)
    wd.terminate()
    wd.wait(timeout=5)
    hb.unlink(missing_ok=True)
    topology.down()
    return {"safe_state_s": round(restored_at - t_last, 3) if restored_at else None,
            "timeout_s": cfg.watchdog_timeout_s}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=3)
    a = ap.parse_args(argv)
    events = EventLog()
    bad = [bad_rate_trial(events) for _ in range(a.trials)]
    wds = [watchdog_trial() for _ in range(a.trials)]

    def med(xs):
        xs = [x for x in xs if x is not None]
        return round(float(np.median(xs)), 3) if xs else None

    out = {"generated": time.strftime("%Y-%m-%d %H:%M:%S"), "trials": a.trials,
           "bad_rate": {"runs": bad, "rolled_back": sum(r["outcome"] == "rolled_back" for r in bad),
                        "detect_s_median": med([r["detect_s"] for r in bad]),
                        "restore_s_median": med([r["restore_s"] for r in bad])},
           "watchdog": {"runs": wds, "safe_state_s_median": med([r["safe_state_s"] for r in wds])},
           "invalid_rate": "rejected by the safety shield before any kernel change (tests/test_faults.py)"}
    RESULTS_DIR.mkdir(exist_ok=True)
    (RESULTS_DIR / "faults.json").write_text(json.dumps(out, indent=2))
    print(json.dumps({k: v for k, v in out.items() if k not in ("generated",)}, indent=1, default=str)[:1500])


if __name__ == "__main__":
    main()
