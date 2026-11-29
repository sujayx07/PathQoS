"""Scenario engine: starts seeded traffic, schedules link events and intents, and computes metrics.

Used by the batch experiment runner (fresh testbed per run) and by the live daemon
(existing testbed and controller).
"""
from __future__ import annotations

import csv
import json
import random
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np
import yaml

from ..config import CDN_V4, CDN_V6, DEVICES, NS_CLIENT, NS_SERVER, ROOT, SERVER_V4, SERVER_V6, Config
from ..netbed import topology
from ..sysexec import popen, run
from ..traffic.models import CALL_PORTS, GAME_PORTS, pick_port
from . import metrics as M

SCENARIO_DIR = ROOT / "scenarios"
LATENCY_TARGET_MS = 50.0


def load_scenario(name: str) -> dict:
    for p in SCENARIO_DIR.glob("*.yaml"):
        d = yaml.safe_load(p.read_text())
        if d["name"] == name or p.stem == name or name == d["name"].split("_")[0]:
            return d
    raise KeyError(f"unknown scenario {name}")


def list_scenarios() -> list[dict]:
    out = []
    for p in sorted(SCENARIO_DIR.glob("*.yaml")):
        d = yaml.safe_load(p.read_text())
        out.append({"name": d["name"], "title": d["title"], "duration_s": d["duration_s"],
                    "link_dl_mbps": d["link_dl_mbps"], "flows": d["flows"], "events": d.get("events", [])})
    return out


def _py(*args) -> list[str]:
    return [sys.executable, "-m", "pathqos.traffic.gen", *map(str, args)]


class ScenarioRun:
    def __init__(self, cfg: Config, scenario: dict, controller, seed: int, outdir: Path):
        self.cfg, self.sc, self.ctl, self.seed = cfg, scenario, controller, seed
        self.out = outdir
        self.out.mkdir(parents=True, exist_ok=True)
        self.procs: list[subprocess.Popen] = []
        self.rng = random.Random(seed)
        self.flows = []
        self.t0 = None
        self._stop = threading.Event()
        self.progress = 0.0
        self.status = "prepared"

    # ---------------------------------------------------------------- setup
    def _spawn(self, argv, ns, stdout=None):
        p = popen(argv, ns=ns, cwd=str(ROOT), stdout=stdout or subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.procs.append(p)
        return p

    def prepare(self) -> None:
        dur = self.sc["duration_s"]
        self._spawn(_py("stream-server", "--bind", CDN_V4, "--port", 443, "--duration", dur), NS_SERVER)
        self._spawn(_py("stream-server", "--bind", CDN_V6, "--port", 443, "--duration", dur), NS_SERVER)
        run(["iperf3", "-s", "-D", "-B", SERVER_V4, "-p", "443"], ns=NS_SERVER, check=False)
        for i, f in enumerate(self.sc["flows"]):
            f = dict(f)
            f["idx"] = i
            dev_v4, dev_v6 = DEVICES[f["device"]]
            v6 = f.get("ipv6", False)
            f["home_ip"] = dev_v6 if v6 else dev_v4
            if f["kind"] == "call":
                f["port"] = pick_port(self.rng, CALL_PORTS)
                f["log"] = str(self.out / f"call_{i}.csv")
                self._spawn(_py("call-recv", "--bind", f["home_ip"], "--port", f["port"],
                                "--duration", f["stop_s"], "--log", f["log"]), NS_CLIENT)
            elif f["kind"] == "game":
                f["port"] = pick_port(self.rng, GAME_PORTS)
                f["log"] = str(self.out / f"game_{i}.csv")
                self._spawn(_py("game-echo", "--bind", SERVER_V6 if v6 else SERVER_V4, "--port", f["port"],
                                "--seed", self.seed + i, "--duration", f["stop_s"]), NS_SERVER)
            elif f["kind"] == "stream":
                f["log"] = str(self.out / f"stream_{i}.csv")
            elif f["kind"] == "bulk":
                f["log"] = str(self.out / f"bulk_{i}.json")
            self.flows.append(f)
        time.sleep(0.6)

    def labels(self) -> dict:
        """Ground truth per (device ip, proto) for live classification accuracy."""
        kind_label = {"call": ("udp", "call"), "game": ("udp", "gaming"), "stream": ("tcp", "streaming"),
                      "bulk": ("tcp", "bulk")}
        return {(f["home_ip"], kind_label[f["kind"]][0]): kind_label[f["kind"]][1] for f in self.flows}

    def _start_flow(self, f: dict) -> None:
        dur = f["stop_s"] - f["start_s"]
        seed = self.seed * 100 + f["idx"]
        if f["kind"] == "call":
            src = SERVER_V6 if ":" in f["home_ip"] else SERVER_V4
            self._spawn(_py("call-send", "--src", src, "--sport", f["port"], "--dst", f["home_ip"], "--port", f["port"],
                            "--seed", seed, "--duration", dur, "--kbps", f.get("kbps", 2000)), NS_SERVER)
        elif f["kind"] == "game":
            dst = SERVER_V6 if ":" in f["home_ip"] else SERVER_V4
            self._spawn(_py("game-client", "--src", f["home_ip"], "--dst", dst, "--port", f["port"], "--seed", seed,
                            "--duration", dur, "--log", f["log"]), NS_CLIENT)
        elif f["kind"] == "stream":
            dst = CDN_V6 if ":" in f["home_ip"] else CDN_V4
            self._spawn(_py("stream-client", "--src", f["home_ip"], "--dst", dst, "--port", 443, "--seed", seed,
                            "--duration", dur, "--mbps", f.get("mbps", 12), "--log", f["log"]), NS_CLIENT)
        elif f["kind"] == "bulk":
            fh = open(f["log"], "w")
            self._spawn(["iperf3", "-c", SERVER_V4, "-p", "443", "-B", f["home_ip"], "-R", "-P", str(f.get("streams", 4)),
                         "-t", str(int(dur)), "-J"], NS_CLIENT, stdout=fh)

    # ---------------------------------------------------------------- run
    def run(self) -> None:
        sched = []
        for f in self.flows:
            sched.append((f["start_s"], "flow", f))
        for e in self.sc.get("events", []):
            sched.append((e["at_s"], "event", e))
        for it in self.sc.get("intents", []):
            sched.append((it["at_s"], "intent", it))
        sched.sort(key=lambda x: (x[0], x[1] != "intent"))
        self.t0 = time.time()
        self.status = "running"
        self.ctl.events.add("experiment.started", "experiments",
                            {"scenario": self.sc["name"], "arm": self.ctl.arm, "seed": self.seed})
        tail = threading.Thread(target=self._tail_calls, daemon=True)
        tail.start()
        for at, kind, obj in sched:
            while time.time() - self.t0 < at:
                if self._stop.wait(0.05):
                    break
            if self._stop.is_set():
                break
            if kind == "flow":
                self._start_flow(obj)
            elif kind == "event":
                topology.set_bottleneck(obj["set_link_dl_mbps"], obj["set_link_ul_mbps"], self.cfg)
                self.ctl.events.add("link.changed", "testbed", {"dl_mbps": obj["set_link_dl_mbps"],
                                                                "ul_mbps": obj["set_link_ul_mbps"], "emulated": True})
            elif kind == "intent" and self.ctl.classifying:
                self.ctl.create_intent(obj["device"], obj["goal"], obj["ttl_min"])
        end = self.t0 + self.sc["duration_s"] + 2
        while time.time() < end and not self._stop.is_set():
            self.progress = min(1.0, (time.time() - self.t0) / (self.sc["duration_s"] + 2))
            time.sleep(0.2)
        self.progress = 1.0
        self._stop.set()
        tail.join(timeout=2)
        self.cleanup()
        self.status = "finished"

    def stop(self) -> None:
        self._stop.set()

    def cleanup(self) -> None:
        for p in self.procs:
            if p.poll() is None:
                p.terminate()
        for p in self.procs:
            try:
                p.wait(timeout=3)
            except subprocess.TimeoutExpired:
                p.kill()
        run(["pkill", "-f", "iperf3 -s -D -B"], check=False, quiet=True)

    def _tail_calls(self) -> None:
        pos = {}
        while not self._stop.is_set():
            for f in self.flows:
                if f["kind"] != "call":
                    continue
                start = pos.get(f["log"], 0)
                try:
                    with open(f["log"], "rb") as fh:
                        fh.seek(start)
                        raw = fh.read()
                except OSError:  # not created yet, or a transient read error on a Windows-mounted path
                    continue
                raw = raw[:raw.rfind(b"\n") + 1]  # complete lines only; a partial line is re-read next time
                pos[f["log"]] = start + len(raw)
                data = raw.decode(errors="replace")
                for line in data.splitlines():
                    parts = line.split(",")
                    if len(parts) == 4 and parts[0].isdigit():
                        rv, sn = int(parts[2]), int(parts[1])
                        self.ctl.call_samples.append((rv / 1e9, (rv - sn) / 1e6))
            time.sleep(0.5)

    # ---------------------------------------------------------------- metrics
    def metrics(self) -> dict:
        sc, t0 = self.sc, self.t0
        res = {"scenario": sc["name"], "arm": self.ctl.arm, "seed": self.seed, "duration_s": sc["duration_s"]}
        onset = sc.get("onset_s", 0)
        end = sc["duration_s"]
        for f in self.flows:
            if f["kind"] == "call":
                st, owd, seq = M.owd_series(M.read_rows(f["log"]), t0)
                if len(st) == 0:
                    res["call_error"] = "no call packets received"
                    continue
                post = (st >= onset)
                res["call_p50_ms"] = M.pct(owd[post], 50)
                res["call_p95_ms"] = M.pct(owd[post], 95)
                res["call_late_transient_pct"] = _pc(M.late_fraction(st, owd, seq, M.CALL_DEADLINE_MS, onset, onset + 30))
                res["call_late_steady_pct"] = _pc(M.late_fraction(st, owd, seq, M.CALL_DEADLINE_MS, onset + 30, end))
                lf = M.late_fraction(st, owd, seq, M.CALL_DEADLINE_MS, onset, end) or 0.0
                res["call_late_pct"] = _pc(lf)
                res["voice_mos"] = M.e_model_mos(res["call_p50_ms"] or 0, lf)
                res["call_family"] = "IPv6" if ":" in f["home_ip"] else "IPv4"
                if "drop_s" in sc:
                    d = sc["drop_s"]
                    nxt = min([e["at_s"] for e in sc["events"] if e["at_s"] > d] + [end])
                    rt, rv = M.rolling_p95(st, owd)
                    win = [v for t, v in zip(rt, rv) if d <= t <= nxt]
                    res["drop_peak_ms"] = max(win) if win else None
                    res["drop_late_pct"] = _pc(M.late_fraction(st, owd, seq, M.CALL_DEADLINE_MS, d, nxt))
                    res["recovery_s"] = M.recovery_time(st, owd, d, nxt, LATENCY_TARGET_MS)
                    res["recovered"] = res["recovery_s"] is not None
                res["_series"] = {"t": [round(x, 3) for x in st[::5].tolist()], "owd": [round(x, 2) for x in owd[::5].tolist()]}
            elif f["kind"] == "game":
                st, rtt, seq = M.owd_series(M.read_rows(f["log"]), t0)
                if len(st):
                    post = st >= onset
                    res["game_rtt_p95_ms"] = M.pct(rtt[post], 95)
                    res["game_late_pct"] = _pc(M.late_fraction(st, rtt, seq, 2 * M.GAME_DEADLINE_MS, onset, end))
            elif f["kind"] == "stream":
                rows = []
                try:
                    with open(f["log"]) as fh:
                        rows = list(csv.DictReader(fh))
                except FileNotFoundError:
                    pass
                if rows:
                    b = sum(int(r["bytes"]) for r in rows)
                    span = (int(rows[-1]["end_ns"]) - int(rows[0]["start_ns"])) / 1e9
                    late = sum(1 for r in rows if (int(r["end_ns"]) - int(r["start_ns"])) / 1e9 > 2.0)
                    res.setdefault("tv_mbps", {})[f["device"]] = round(b * 8 / max(span, 1e-3) / 1e6, 3)
                    res.setdefault("tv_late_segments_pct", {})[f["device"]] = round(100 * late / len(rows), 2)
            elif f["kind"] == "bulk":
                try:
                    j = json.loads(Path(f["log"]).read_text())
                    res["bulk_mbps"] = round(j["end"]["sum_received"]["bits_per_second"] / 1e6, 3)
                except Exception:
                    res["bulk_mbps"] = None
        if res.get("bulk_mbps") is not None:
            res["bulk_pct_of_link"] = round(100 * res["bulk_mbps"] / sc["link_dl_mbps"], 2)
        if "tv_mbps" in res:
            tv = res["tv_mbps"]
            res["tv_min_mbps"] = min(tv.values())
            res["jain_tvs"] = _r(M.jain(list(tv.values())))
            demands = {k: 12 * 1.15 for k in tv}
            thr = dict(tv)
            if res.get("bulk_mbps") is not None:
                thr["bulk"], demands["bulk"] = res["bulk_mbps"], sc["link_dl_mbps"]
            res["jain_demand_norm"] = _r(M.demand_normalised_jain(thr, demands, sc["link_dl_mbps"] * 0.95))
        res["controller_cpu_pct"] = _r(float(np.mean(self.ctl.cpu_samples))) if self.ctl.cpu_samples else None
        res["rate_changes"] = sum(1 for t, _, _ in self.ctl.estimator.changes if t >= t0) if self.ctl.adaptive else 0
        res["rate_changes_per_min"] = round(res["rate_changes"] / (sc["duration_s"] / 60), 2)
        if self.ctl.class_log:
            labs = self.labels()
            judged = [(c["cls"], labs.get((c["key"][1], c["key"][0]))) for c in self.ctl.class_log]
            judged = [(p, y) for p, y in judged if y]
            if judged:
                decided = [(p, y) for p, y in judged if p != "unknown"]
                res["live_class_accuracy_pct"] = round(100 * sum(p == y for p, y in judged) / len(judged), 1)
                res["live_class_decided_accuracy_pct"] = (round(100 * sum(p == y for p, y in decided) / len(decided), 1)
                                                         if decided else None)
                res["live_class_unknown_pct"] = round(100 * (len(judged) - len(decided)) / len(judged), 1)
                res["live_class_n"] = len(judged)
        res["verifications"] = [{"outcome": v["outcome"], "reason": v["reason"]} for v in self.ctl.verifications]
        return res

    def save(self, res: dict) -> None:
        series = res.pop("_series", None)
        (self.out / "metrics.json").write_text(json.dumps(res, indent=2, default=float))
        if series:
            (self.out / "call_series.json").write_text(json.dumps(series))
        with open(self.out / "telemetry.csv", "w", newline="") as fh:
            tel = list(self.ctl.telemetry_all) if hasattr(self.ctl, "telemetry_all") else list(self.ctl.telemetry)
            if tel:
                w = csv.DictWriter(fh, fieldnames=list(tel[0].keys()))
                w.writeheader()
                for row in tel:
                    row = dict(row)
                    row["t"] = round(row["t"] - self.t0, 3)
                    w.writerow(row)


def _pc(x):
    return None if x is None else round(100 * x, 3)


def _r(x):
    return None if x is None else round(x, 4)
