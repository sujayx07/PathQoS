"""Batch experiments: arms x scenarios x paired seeds, plus A/A runs for the noise band.

Usage: python -m pathqos.eval.runner [--scenarios s1,s2,s3] [--arms all] [--seeds 3] [--aa 5]
Every run builds a fresh testbed. Results go to results/runs/<scenario>/<arm>/seed<N>/.
"""
from __future__ import annotations

import argparse
import json
import shutil
import time
from pathlib import Path

from ..config import RESULTS_DIR, load_config
from ..controller.core import ARMS, Controller
from ..controller.events import EventLog
from ..netbed import topology
from .scenario import ScenarioRun, load_scenario


def run_one(scenario: dict, arm: str, seed: int, outdir: Path, events: EventLog) -> dict:
    cfg = load_config()
    cfg.link_dl_mbps, cfg.link_ul_mbps = scenario["link_dl_mbps"], scenario["link_ul_mbps"]
    topology.up(cfg)
    ctl = Controller(cfg, arm, events=events, nominal_dl=scenario["link_dl_mbps"],
                     nominal_ul=scenario["link_ul_mbps"], heartbeat=False)
    run = ScenarioRun(cfg, scenario, ctl, seed, outdir)
    run.prepare()
    ctl.labels = run.labels()
    ctl.start()
    time.sleep(1.0)
    try:
        run.run()
    finally:
        ctl.stop()
    res = run.metrics()
    run.save(res)
    topology.down()
    return res


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenarios", default="s1_iso_call,s2_wan_drop,s3_tv_gaming")
    ap.add_argument("--arms", default="all")
    ap.add_argument("--seeds", type=int, default=3)
    ap.add_argument("--seed0", type=int, default=1)
    ap.add_argument("--aa", type=int, default=5, help="A/A repeats of one arm/scenario/seed for the noise band")
    ap.add_argument("--clean", action="store_true")
    a = ap.parse_args(argv)
    arms = list(ARMS) if a.arms == "all" else a.arms.split(",")
    scen = [load_scenario(s) for s in a.scenarios.split(",")]
    root = RESULTS_DIR / "runs"
    if a.clean and root.exists():
        shutil.rmtree(root)
    events = EventLog()
    total = len(scen) * len(arms) * a.seeds + a.aa
    n, t_start = 0, time.time()
    manifest = {"started": time.strftime("%Y-%m-%d %H:%M:%S"), "arms": arms,
                "scenarios": [s["name"] for s in scen], "seeds": list(range(a.seed0, a.seed0 + a.seeds)), "aa": a.aa}
    for sc in scen:
        for seed in range(a.seed0, a.seed0 + a.seeds):
            for arm in arms:  # same seed across arms = paired comparison
                n += 1
                out = root / sc["name"] / arm / f"seed{seed}"
                t = time.time()
                res = run_one(sc, arm, seed, out, events)
                print(f"[{n}/{total}] {sc['name']:<13} {arm:<14} seed {seed}: "
                      f"call p95={res.get('call_p95_ms')} late={res.get('call_late_pct')} "
                      f"game p95={res.get('game_rtt_p95_ms')} bulk={res.get('bulk_mbps')} "
                      f"({time.time() - t:.0f}s)", flush=True)
    aa_sc = scen[0]
    for i in range(a.aa):
        n += 1
        out = root / "_aa" / f"run{i}"
        res = run_one(aa_sc, "pathqos", a.seed0, out, events)
        print(f"[{n}/{total}] A/A {aa_sc['name']} pathqos seed {a.seed0} #{i}: call p95={res.get('call_p95_ms')}",
              flush=True)
    manifest["finished"] = time.strftime("%Y-%m-%d %H:%M:%S")
    manifest["wall_minutes"] = round((time.time() - t_start) / 60, 1)
    (RESULTS_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2))
    from .report import build
    build()


if __name__ == "__main__":
    main()
