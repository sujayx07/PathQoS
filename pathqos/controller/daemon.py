"""Live daemon: testbed + controller + REST/WebSocket API for the dashboard.

Usage (root, inside Linux): python -m pathqos.controller.daemon [--arm pathqos] [--resume]
The API binds to 127.0.0.1 only. State-changing endpoints need the X-PathQoS-Token header
(value from the PATHQOS_TOKEN environment variable; see .env.example).
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field

from .. import sysexec
from ..config import CLASSES, DEVICES, RESULTS_DIR, ROOT, RUN_DIR, load_config
from ..eval.scenario import ScenarioRun, list_scenarios, load_scenario
from ..netbed import deps, topology
from .core import ARMS, Controller
from .events import EventLog
from .policy import GOAL_CLASS, build_plan, validate_plan
from .watchdog import STATUS as WATCHDOG_STATUS

TOKEN = os.environ.get("PATHQOS_TOKEN", "")


class Live:
    def __init__(self):
        self.cfg = load_config()
        self.events = EventLog()
        self.ctl: Controller | None = None
        self.run: ScenarioRun | None = None
        self.run_thread: threading.Thread | None = None
        self.run_info: dict = {}
        self.lock = threading.Lock()
        self._deps_cache = (0.0, None)

    def start(self, arm: str, rebuild: bool) -> None:
        if rebuild or not topology.exists():
            topology.up(self.cfg)
            self.events.add("testbed.built", "testbed", topology.describe())
        self.ctl = Controller(self.cfg, arm, events=self.events, nominal_dl=self.cfg.link_dl_mbps,
                              nominal_ul=self.cfg.link_ul_mbps)
        self.ctl.start()

    def switch_arm(self, arm: str) -> None:
        with self.lock:
            self.stop_scenario()
            if self.ctl:
                self.ctl.stop()
            self.ctl = Controller(self.cfg, arm, events=self.events, nominal_dl=topology.bottleneck()["dl_mbps"] or
                                  self.cfg.link_dl_mbps, nominal_ul=self.cfg.link_ul_mbps)
            self.ctl.start()

    def stop_scenario(self) -> None:
        if self.run and self.run.status == "running":
            self.run.stop()
            if self.run_thread:
                self.run_thread.join(timeout=10)

    def deps(self) -> dict:
        t, d = self._deps_cache
        if not d or time.time() - t > 30:
            d = deps.check()
            self._deps_cache = (time.time(), d)
        return d


L = Live()
app = FastAPI(title="PathQoS controller API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
                   allow_methods=["*"], allow_headers=["*"])


@app.on_event("shutdown")
def _graceful_stop():
    # A clean stop removes the heartbeat so the watchdog does not treat it as a crash.
    L.stop_scenario()
    if L.ctl:
        L.ctl.stop()
    (RUN_DIR / "heartbeat").unlink(missing_ok=True)


def auth(x_pathqos_token: str = Header(default="")):
    if TOKEN and x_pathqos_token != TOKEN:
        raise HTTPException(401, "missing or wrong X-PathQoS-Token")


def ctl() -> Controller:
    if not L.ctl:
        raise HTTPException(503, "controller not running")
    return L.ctl


# ------------------------------------------------------------------ system
@app.get("/api/health")
def health():
    hb = None
    try:
        hb = json.loads((RUN_DIR / "heartbeat").read_text())
    except (OSError, json.JSONDecodeError):
        pass
    return {"ok": L.ctl is not None, "arm": L.ctl.arm if L.ctl else None, "pid": os.getpid(),
            "heartbeat_age_s": round(time.time() - hb["ts"], 2) if hb else None,
            "testbed": topology.exists(), "time": time.time()}


@app.get("/api/system/info")
def system_info():
    wd = None
    try:
        wd = json.loads(WATCHDOG_STATUS.read_text())
        wd["age_s"] = round(time.time() - wd["ts"], 2)
    except (OSError, json.JSONDecodeError):
        pass
    db_ok = True
    try:
        L.events.query(limit=1)
    except Exception:
        db_ok = False
    return {"dependencies": L.deps(), "watchdog": wd, "database": {"ok": db_ok, "path": str(L.events.path)},
            "controller": {"running": L.ctl is not None, "arm": L.ctl.arm if L.ctl else None,
                           "cpu_pct": L.ctl.state()["cpu_pct"] if L.ctl else None},
            "api": {"host": L.cfg.api_host, "port": L.cfg.api_port, "auth": bool(TOKEN)}}


@app.get("/api/topology")
def get_topology():
    d = topology.describe()
    d["router"] = ctl().enforcer.stats() if L.ctl else None
    return d


# ------------------------------------------------------------------ live state
@app.get("/api/state")
def state():
    c = ctl()
    s = c.state()
    s["scenario"] = scenario_status()
    s["arms"] = list(ARMS)
    s["devices"] = list(DEVICES)
    s["goals"] = list(GOAL_CLASS)
    return s


@app.get("/api/telemetry")
def telemetry(seconds: float = 60):
    c = ctl()
    now = time.time()
    return [x for x in list(c.telemetry) if x["t"] >= now - seconds]


@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    last_event = 0
    try:
        while True:
            if L.ctl:
                c = L.ctl
                evs = L.events.query(limit=30, after_id=last_event) if last_event else L.events.query(limit=30)
                if evs:
                    last_event = max(e["id"] for e in evs)
                await sock.send_text(json.dumps({
                    "telemetry": c.telemetry[-1] if c.telemetry else None,
                    "state": {k: v for k, v in c.state().items()},
                    "events": evs, "scenario": scenario_status(), "flows": len(c.flows()),
                }, default=str))
            await asyncio.sleep(0.5)
    except (WebSocketDisconnect, RuntimeError):
        return


# ------------------------------------------------------------------ flows / classifier
@app.get("/api/flows")
def flows():
    return ctl().flows()


class ClassBody(BaseModel):
    cls: str = Field(alias="class")


@app.put("/api/flows/{flow_id}/class", dependencies=[Depends(auth)])
def set_flow_class(flow_id: str, body: ClassBody):
    if body.cls not in CLASSES:
        raise HTTPException(422, f"class must be one of {CLASSES}")
    try:
        ctl().override_flow(flow_id, body.cls)
    except KeyError:
        raise HTTPException(404, "flow not found")
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    return {"ok": True}


@app.get("/api/classifier")
def classifier():
    c = ctl()
    status = c.classifier.status() if c.classifier else {"mode": None, "note": f"arm '{c.arm}' does not classify"}
    p = RESULTS_DIR / "classifier_eval.json"
    status["evaluation"] = json.loads(p.read_text()) if p.exists() else None
    return status


# ------------------------------------------------------------------ intents
class IntentBody(BaseModel):
    device: str
    goal: str
    ttl_min: float
    bandwidth_mbps: float | None = None


@app.get("/api/intents")
def intents():
    now = time.time()
    return [i.as_dict(now) for i in ctl().intents.all()]


@app.post("/api/intents", dependencies=[Depends(auth)])
def create_intent(body: IntentBody):
    try:
        it = ctl().create_intent(body.device, body.goal, body.ttl_min, body.bandwidth_mbps)
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    return it.as_dict()


@app.delete("/api/intents/{iid}", dependencies=[Depends(auth)])
def delete_intent(iid: str):
    it = ctl().revoke_intent(iid)
    if not it:
        raise HTTPException(404, "intent not found")
    return it.as_dict()


class ExtendBody(BaseModel):
    minutes: float


@app.post("/api/intents/{iid}/extend", dependencies=[Depends(auth)])
def extend_intent(iid: str, body: ExtendBody):
    try:
        it = ctl().intents.extend(iid, body.minutes)
    except ValueError as e:
        raise HTTPException(409, str(e))
    L.events.add("intent.extended", "intents", it.as_dict(), intent_id=iid)
    return it.as_dict()


# ------------------------------------------------------------------ policies
@app.get("/api/policies/current")
def policy_current():
    c = ctl()
    plan = c.enforcer.current
    ok, probs = c.enforcer.readback(plan) if plan else (False, ["no plan applied"])
    snap = c.enforcer.snapshot()
    return {"plan": plan, "readback_ok": ok, "readback_problems": probs, "snapshot_hash": snap["hash"],
            "kernel": snap["kernel"], "stats": c.enforcer.stats()}


@app.get("/api/policies/history")
def policy_history():
    return list(reversed(list(ctl().verifications)))


@app.get("/api/commands")
def commands(n: int = 100):
    return list(reversed(sysexec.recent(n)))


class RateBody(BaseModel):
    rate_dl_mbps: float


def _manual_plan(c: Controller, rate: float) -> dict:
    mode = c.enforcer.current["mode"] if c.enforcer.current else "htb"
    return build_plan(mode, rate, c.ul_rate, c.cfg, c.intents.active() if c.classifying else [])


@app.post("/api/policies/validate")
def policy_validate(body: RateBody):
    c = ctl()
    plan = _manual_plan(c, body.rate_dl_mbps)
    errs = validate_plan(plan, c.cfg)
    return {"plan": plan, "valid": not errs, "violations": errs}


@app.post("/api/policies/apply", dependencies=[Depends(auth)])
def policy_apply(body: RateBody):
    c = ctl()
    plan = _manual_plan(c, body.rate_dl_mbps)
    c.submit_policy_change(f"manual shaper rate {body.rate_dl_mbps} Mbps", plan=plan)
    return {"submitted": True, "plan": plan, "note": "verification runs for the configured window; see history"}


# ------------------------------------------------------------------ faults
@app.post("/api/faults/{kind}", dependencies=[Depends(auth)])
def fault(kind: str):
    c = ctl()
    if kind == "invalid-rate":
        plan = _manual_plan(c, c.cfg.max_rate_mbps * 10)
        c.submit_policy_change("fault injection: out-of-bounds shaper rate", plan=plan)
        return {"injected": kind, "expect": "rejected by the safety shield before any kernel change"}
    if kind == "bad-rate":
        true = topology.bottleneck()["dl_mbps"] or c.cfg.link_dl_mbps
        rate = min(c.cfg.max_rate_mbps, round(true * 3, 1))
        plan = _manual_plan(c, rate)
        c.submit_policy_change(f"fault injection: shaper set to {rate} Mbps on a {true} Mbps line", plan=plan)
        return {"injected": kind, "expect": "verifier sees interactive p95 rise and restores the snapshot "
                                            "(needs competing load, e.g. a running scenario)"}
    if kind == "kill-controller":
        L.events.add("fault.kill_controller", "faults", {"pid": os.getpid()})
        threading.Timer(0.4, lambda: os.kill(os.getpid(), signal.SIGKILL)).start()
        return {"injected": kind, "expect": "API goes offline; watchdog restores the safe config and restarts it"}
    raise HTTPException(404, "fault kinds: invalid-rate, bad-rate, kill-controller")


# ------------------------------------------------------------------ arms / link / testbed
class ArmBody(BaseModel):
    arm: str


@app.post("/api/arm", dependencies=[Depends(auth)])
def set_arm(body: ArmBody):
    if body.arm not in ARMS:
        raise HTTPException(422, f"arm must be one of {ARMS}")
    L.switch_arm(body.arm)
    return {"arm": body.arm}


class LinkBody(BaseModel):
    dl_mbps: float
    ul_mbps: float | None = None


@app.post("/api/link", dependencies=[Depends(auth)])
def set_link(body: LinkBody):
    try:
        topology.set_bottleneck(body.dl_mbps, body.ul_mbps or L.cfg.link_ul_mbps, L.cfg)
    except ValueError as e:
        raise HTTPException(422, str(e))
    L.events.add("link.changed", "testbed", {"dl_mbps": body.dl_mbps, "emulated": True})
    return topology.bottleneck()


@app.post("/api/testbed/reset", dependencies=[Depends(auth)])
def reset():
    with L.lock:
        L.stop_scenario()
        arm = L.ctl.arm if L.ctl else "pathqos"
        if L.ctl:
            L.ctl.stop()
        L.start(arm, rebuild=True)
    return {"ok": True}


# ------------------------------------------------------------------ scenarios
@app.get("/api/scenarios")
def scenarios():
    return list_scenarios()


def scenario_status() -> dict:
    r = L.run
    if not r:
        return {"status": "idle"}
    elapsed = time.time() - r.t0 if r.t0 else 0.0
    progress = 1.0 if r.status == "finished" else min(0.99, elapsed / (r.sc["duration_s"] + 2)) if r.t0 else 0.0
    return {**L.run_info, "status": r.status, "progress": round(progress, 3), "elapsed_s": round(elapsed, 1)}


class ScenarioBody(BaseModel):
    name: str
    seed: int = 1


@app.post("/api/scenarios/run", dependencies=[Depends(auth)])
def run_scenario(body: ScenarioBody):
    if L.run and L.run.status == "running":
        raise HTTPException(409, "a scenario is already running")
    try:
        sc = load_scenario(body.name)
    except KeyError:
        raise HTTPException(404, "unknown scenario")
    c = ctl()
    topology.set_bottleneck(sc["link_dl_mbps"], sc["link_ul_mbps"], L.cfg)
    out = RESULTS_DIR / "live" / f"{sc['name']}_{int(time.time())}"
    L.run = ScenarioRun(L.cfg, sc, c, body.seed, out)
    L.run_info = {"name": sc["name"], "title": sc["title"], "duration_s": sc["duration_s"], "arm": c.arm,
                  "seed": body.seed, "outdir": str(out.relative_to(ROOT))}

    def go():
        r = L.run
        r.prepare()
        c.labels = r.labels()
        r.run()
        res = r.metrics()
        r.save(res)
        L.run_info["metrics"] = res
        L.events.add("experiment.completed", "experiments", {k: v for k, v in res.items() if k != "verifications"})

    L.run_thread = threading.Thread(target=go, daemon=True)
    L.run_thread.start()
    return scenario_status()


@app.post("/api/scenarios/stop", dependencies=[Depends(auth)])
def stop_scenario():
    L.stop_scenario()
    return scenario_status()


@app.get("/api/scenarios/status")
def get_scenario_status():
    return scenario_status()


# ------------------------------------------------------------------ results / events / settings
@app.get("/api/results/summary")
def results_summary():
    p = RESULTS_DIR / "summary.json"
    if not p.exists():
        raise HTTPException(404, "not measured yet: run `sudo ./demo.sh all`")
    return json.loads(p.read_text())


@app.get("/api/results/report", response_class=HTMLResponse)
def results_report():
    p = RESULTS_DIR / "report.html"
    if not p.exists():
        raise HTTPException(404, "not measured yet")
    return p.read_text(encoding="utf-8")


@app.get("/api/results/runs.csv")
def results_csv():
    p = RESULTS_DIR / "runs.csv"
    if not p.exists():
        raise HTTPException(404, "not measured yet")
    return FileResponse(p, media_type="text/csv", filename="pathqos_runs.csv")


@app.get("/api/results/run")
def results_run(scenario: str, arm: str, seed: int = 1):
    d = RESULTS_DIR / "runs" / scenario / arm / f"seed{seed}"
    if not (d / "telemetry.csv").exists():
        raise HTTPException(404, "not measured")
    import csv
    tel = list(csv.DictReader(open(d / "telemetry.csv")))
    calls = json.loads((d / "call_series.json").read_text()) if (d / "call_series.json").exists() else None
    return {"telemetry": tel, "call": calls, "metrics": json.loads((d / "metrics.json").read_text()),
            "recorded": True}


@app.get("/api/events")
def events(limit: int = 200, type: str | None = None, component: str | None = None, after_id: int | None = None):
    return L.events.query(limit=min(limit, 1000), type_=type, component=component, after_id=after_id)


@app.get("/api/settings")
def get_settings():
    return L.cfg.to_dict()


@app.put("/api/settings", dependencies=[Depends(auth)])
def put_settings(values: dict):
    try:
        L.cfg.update(values)
    except (ValueError, TypeError) as e:
        raise HTTPException(422, str(e))
    L.events.add("settings.changed", "settings", values)
    return L.cfg.to_dict()


def _ensure_watchdog():
    try:
        wd = json.loads(WATCHDOG_STATUS.read_text())
        if time.time() - wd["ts"] < 3 and Path(f"/proc/{wd['pid']}").exists():
            return
    except (OSError, json.JSONDecodeError, KeyError):
        pass
    subprocess.Popen([sys.executable, "-m", "pathqos.controller.watchdog", "--restart"], cwd=str(ROOT),
                     stdout=open(RUN_DIR / "watchdog.log", "a"), stderr=subprocess.STDOUT, start_new_session=True)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--arm", default="pathqos", choices=ARMS)
    ap.add_argument("--resume", action="store_true", help="reuse an existing testbed (used by the watchdog)")
    ap.add_argument("--no-watchdog", action="store_true")
    a = ap.parse_args(argv)
    if os.geteuid() != 0:
        sys.exit("pathqos daemon needs root inside Linux for tc/nft in the testbed namespaces")
    RUN_DIR.mkdir(parents=True, exist_ok=True)
    (RUN_DIR / "heartbeat").unlink(missing_ok=True)
    L.start(a.arm, rebuild=not a.resume)
    if not a.no_watchdog:
        _ensure_watchdog()
    uvicorn.run(app, host=L.cfg.api_host, port=L.cfg.api_port, log_level="warning")


if __name__ == "__main__":
    main()
