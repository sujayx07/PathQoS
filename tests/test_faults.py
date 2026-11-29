"""Fault injection on the real testbed (needs root inside Linux; skipped otherwise)."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(not hasattr(os, "geteuid") or os.geteuid() != 0, reason="needs root in Linux")

from pathqos.config import RUN_DIR, Config  # noqa: E402
from pathqos.controller.core import Controller  # noqa: E402
from pathqos.controller.events import EventLog  # noqa: E402
from pathqos.controller.policy import build_plan  # noqa: E402
from pathqos.controller.verifier import verified_change  # noqa: E402
from pathqos.netbed import topology  # noqa: E402
from pathqos.sysexec import run  # noqa: E402


@pytest.fixture
def bed(tmp_path):
    cfg = Config()
    topology.up(cfg)
    ev = EventLog(tmp_path / "ev.db")
    ctl = Controller(cfg, "rules", events=ev, heartbeat=False)
    ctl.start()
    time.sleep(1.5)
    yield cfg, ctl, ev
    ctl.stop()
    run(["pkill", "-f", "iperf3"], check=False)
    topology.down()


def _load(seconds=20):
    run(["iperf3", "-s", "-D", "-B", "10.10.3.2", "-p", "443"], ns="pq-server", check=False)
    time.sleep(0.4)
    return subprocess.Popen(["ip", "netns", "exec", "pq-client", "iperf3", "-c", "10.10.3.2", "-p", "443",
                             "-B", "10.10.1.40", "-R", "-P", "4", "-t", str(seconds)], stdout=subprocess.DEVNULL)


def test_out_of_bounds_plan_is_rejected_without_kernel_change(bed):
    cfg, ctl, ev = bed
    before = ctl.enforcer.snapshot()["hash"]
    res = verified_change(ctl.enforcer, build_plan("htb", cfg.max_rate_mbps * 10, 9, cfg), ev,
                          ctl.samples_since, 1.0, cfg.noise_band_ms, "test")
    assert res["outcome"] == "rejected"
    assert ctl.enforcer.snapshot()["hash"] == before


def test_bad_rate_is_rolled_back(bed):
    cfg, ctl, ev = bed
    topology.set_bottleneck(20, 20, cfg)
    p = _load(25)
    time.sleep(8)  # estimator settles to ~20 Mbps
    good = ctl.enforcer.current
    with ctl.verifying:
        res = verified_change(ctl.enforcer, build_plan("htb", 60, 9, cfg), ev, ctl.samples_since, 2.0,
                              cfg.noise_band_ms, "test: shaper far above the line rate")
    p.terminate()
    assert res["outcome"] == "rolled_back", res["steps"]
    assert ctl.enforcer.readback(good)[0]
    rb = [s for s in res["steps"] if s["step"] == "rolled_back"][0]
    assert rb["ok"] and rb["detect_ms"] < 5000


def test_watchdog_restores_safe_state(tmp_path):
    cfg = Config()
    topology.up(cfg)
    try:
        hb = RUN_DIR / "heartbeat"
        RUN_DIR.mkdir(parents=True, exist_ok=True)
        hb.write_text(json.dumps({"ts": time.time(), "pid": 999999}))
        wd = subprocess.Popen([sys.executable, "-m", "pathqos.controller.watchdog"],
                              cwd=str(Path(__file__).resolve().parents[1]))
        t_kill = time.time()  # heartbeat now stops updating, as if the controller died
        deadline = t_kill + 10
        restored = False
        while time.time() < deadline:
            out = run(["tc", "class", "show", "dev", "r-lan"], ns="pq-router", check=False).stdout
            if "1:1 root rate 15Mbit" in out:
                restored = True
                break
            time.sleep(0.1)
        elapsed = time.time() - t_kill
        wd.terminate()
        wd.wait(timeout=5)
        assert restored, "safe HTB config was not applied"
        assert elapsed < cfg.watchdog_timeout_s + 3
    finally:
        (RUN_DIR / "heartbeat").unlink(missing_ok=True)
        topology.down()
