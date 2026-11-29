"""Controller core: Observe -> Estimate -> Decide -> Enforce -> Verify, plus probes and telemetry.

Arms (used by experiments and live mode):
  fifo           no shaping at the router; the queue forms in the emulated modem
  static-cake    CAKE at a fixed rate (95 % of the nominal line rate)
  adaptive-cake  CAKE with the delay-based estimator, no classification or intents
  rules          estimator + HTB classes + rules classifier + intents + verification
  pathqos        estimator + HTB classes + ML classifier + intents + verification
"""
from __future__ import annotations

import collections
import json
import os
import socket
import struct
import threading
import time

import numpy as np

from ..config import CLASS_MARK, NS_CLIENT, NS_SERVER, PROBE_PORT, RUN_DIR, SERVER_V4, Config
from ..netbed import topology
from .classifier import Classifier
from .enforcer import Enforcer
from .estimator import Estimator
from .events import EventLog
from .features import compute as compute_features
from .observer import Observer
from .policy import GOAL_CLASS, IntentManager, build_plan
from .verifier import p95, verified_change

ARMS = ("fifo", "static-cake", "adaptive-cake", "rules", "pathqos")
PROBE = struct.Struct("!QQ")
HOME_PROBE_IP = "10.10.1.2"


def _in_netns(name: str) -> None:
    fd = os.open(f"/run/netns/{name}", os.O_RDONLY)
    os.setns(fd, os.CLONE_NEWNET)
    os.close(fd)


class Controller:
    def __init__(self, cfg: Config, arm: str = "pathqos", events: EventLog | None = None,
                 nominal_dl: float | None = None, heartbeat: bool = True, nominal_ul: float | None = None):
        if arm not in ARMS:
            raise ValueError(f"arm must be one of {ARMS}")
        self.cfg, self.arm = cfg, arm
        self.events = events or EventLog()
        self.enforcer = Enforcer(cfg)
        self.nominal_dl = nominal_dl or cfg.link_dl_mbps
        self.ul_rate = round(min(cfg.ul_shape_mbps, 0.9 * (nominal_ul or cfg.link_ul_mbps)), 2)
        self.estimator = Estimator(cfg, estimate_mbps=self.nominal_dl, plan_mbps=self.nominal_dl)
        self.intents = IntentManager(cfg)
        self.adaptive = arm in ("adaptive-cake", "rules", "pathqos")
        self.classifying = arm in ("rules", "pathqos")
        self.classifier = Classifier("ml" if arm == "pathqos" else "rules") if self.classifying else None
        self.observer = Observer(cfg.classify_window_s) if self.classifying else None
        self.overrides: dict[str, str] = {}
        self.probe_samples: collections.deque = collections.deque(maxlen=4000)
        self.call_samples: collections.deque = collections.deque(maxlen=20000)
        self.telemetry: collections.deque = collections.deque(maxlen=600)
        self.verifications: collections.deque = collections.deque(maxlen=50)
        self._pending = collections.deque()
        self._stop = threading.Event()
        self._threads: list[threading.Thread] = []
        self.verifying = threading.Lock()
        self.heartbeat = heartbeat
        self._last_bytes = (time.time(), 0)
        self.load_ratio = 0.0
        self.dl_mbps = 0.0
        self.started = None
        self.cpu_samples: list[float] = []
        self.labels: dict[tuple, str] = {}
        self.class_log: list[dict] = []

    # ------------------------------------------------------------------ lifecycle
    def start(self) -> None:
        self.started = time.time()
        RUN_DIR.mkdir(parents=True, exist_ok=True)
        self.enforcer.install_nft()
        plan = self._plan()
        self.enforcer.apply(plan, force=True)
        ok, probs = self.enforcer.readback(plan)
        self.events.add("controller.started", "controller", {"arm": self.arm, "plan": plan, "readback_ok": ok,
                                                              "problems": probs})
        if self.observer:
            self.observer.start()
        for target, name in ((self._probe_rx, "probe-rx"), (self._probe_tx, "probe-tx"), (self._loop, "loop")):
            t = threading.Thread(target=target, name=name, daemon=True)
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop.set()
        if self.observer:
            self.observer.stop()
        for t in self._threads:
            t.join(timeout=2)
        self.events.add("controller.stopped", "controller", {"arm": self.arm})

    # ------------------------------------------------------------------ plan
    def _rates(self) -> tuple[float, float]:
        if self.arm == "static-cake":
            return round(0.95 * self.nominal_dl, 2), self.ul_rate
        return self.estimator.shaper_mbps, self.ul_rate

    def _plan(self) -> dict:
        mode = {"fifo": "fifo", "static-cake": "cake", "adaptive-cake": "cake"}.get(self.arm, "htb")
        dl, ul = self._rates()
        intents = self.intents.active() if self.classifying else []
        return build_plan(mode, dl, ul, self.cfg, intents)

    # ------------------------------------------------------------------ probes
    def _probe_tx(self) -> None:
        _in_netns(NS_SERVER)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.bind((SERVER_V4, PROBE_PORT))
        seq, period = 0, self.cfg.probe_interval_ms / 1000
        nxt = time.perf_counter()
        while not self._stop.is_set():
            try:
                s.sendto(PROBE.pack(seq, time.time_ns()) + b"\0" * 64, (HOME_PROBE_IP, PROBE_PORT))
            except OSError:
                pass
            seq += 1
            nxt += period
            time.sleep(max(0.0, nxt - time.perf_counter()))
        s.close()

    def _probe_rx(self) -> None:
        _in_netns(NS_CLIENT)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.bind((HOME_PROBE_IP, PROBE_PORT))
        s.settimeout(0.5)
        while not self._stop.is_set():
            try:
                data = s.recv(256)
            except socket.timeout:
                continue
            except OSError:
                break
            now = time.time_ns()
            _, sent = PROBE.unpack_from(data)
            sample = (now / 1e9, (now - sent) / 1e6)
            self.probe_samples.append(sample)
            self._pending.append(sample)
        s.close()

    def samples_since(self, t0: float) -> list:
        return [x for x in list(self.probe_samples) if x[0] >= t0]

    # ------------------------------------------------------------------ main loop
    def _loop(self) -> None:
        last_slow = last_tel = 0.0
        proc_t0 = time.process_time()
        wall_t0 = time.time()
        while not self._stop.is_set():
            now = time.time()
            while self._pending:
                _, owd = self._pending.popleft()
                if self.adaptive and not self.verifying.locked():
                    if self.estimator.update(owd, self.load_ratio, now, achieved_mbps=self.dl_mbps):
                        self._apply_rate()
            if now - last_tel >= 0.25:
                self._measure_load(now)
                self._record_telemetry(now)
                if self.heartbeat:
                    self._beat(now)
                last_tel = now
            if now - last_slow >= 0.5:
                self._slow_tick(now)
                last_slow = now
                pt, wt = time.process_time(), time.time()
                if wt - wall_t0 >= 2:
                    self.cpu_samples.append(100 * (pt - proc_t0) / (wt - wall_t0))
                    proc_t0, wall_t0 = pt, wt
            time.sleep(0.02)

    def _apply_rate(self) -> None:
        plan = self._plan()
        try:
            self.enforcer.apply(plan)
            ok, probs = self.enforcer.readback(plan)
        except Exception as e:
            ok, probs = False, [str(e)[:200]]
        self.events.add("capacity.changed", "estimator",
                        {"estimate_mbps": round(self.estimator.estimate_mbps, 2), "shaper_mbps": plan["rate_dl"],
                         "reason": self.estimator.last_reason, "readback_ok": ok, "problems": probs})

    def _measure_load(self, now: float) -> None:
        try:
            st = self.enforcer.stats()["dl"]
            t0, b0 = self._last_bytes
            b = st["bytes"]
            if b >= b0 and now > t0:
                self.dl_mbps = (b - b0) * 8 / (now - t0) / 1e6
            self._last_bytes = (now, b)
            self.router_backlog = st["backlog"]
            self.router_drops = st["drops"]
            self.load_ratio = self.dl_mbps / max(self._rates()[0], 0.1)
        except Exception:
            pass

    def _record_telemetry(self, now: float) -> None:
        recent = [d for t, d in self.samples_since(now - 0.25)]
        calls = [d for t, d in list(self.call_samples) if t >= now - 1.0]
        try:
            isp_backlog = topology.isp_backlog_bytes()
        except Exception:
            isp_backlog = None
        self.telemetry.append({
            "t": round(now, 3),
            "true_dl_mbps": topology.bottleneck().get("dl_mbps"),
            "estimate_mbps": round(self.estimator.estimate_mbps, 2) if self.adaptive else None,
            "shaper_mbps": self._rates()[0] if self.arm != "fifo" else None,
            "probe_ms": round(float(np.median(recent)), 2) if recent else None,
            "call_p95_ms": round(p95(calls), 2) if calls and p95(calls) is not None else None,
            "dl_mbps": round(self.dl_mbps, 2),
            "router_backlog_bytes": getattr(self, "router_backlog", 0),
            "isp_backlog_bytes": isp_backlog,
            "verifying": self.verifying.locked(),
        })

    def _beat(self, now: float) -> None:
        tmp = RUN_DIR / "heartbeat.tmp"
        tmp.write_text(json.dumps({"ts": now, "pid": os.getpid(), "arm": self.arm}))
        os.replace(tmp, RUN_DIR / "heartbeat")

    # ------------------------------------------------------------------ slow tick: classify + intents
    def _slow_tick(self, now: float) -> None:
        for it in self.intents.tick(now):
            self.events.add("intent.expired", "intents", it.as_dict(now), intent_id=it.id)
            self.submit_policy_change(f"lease {it.id} expired: restore baseline", it.id)
        if not self.observer:
            return
        self.observer.tick(now)
        pins = {}
        for it in self.intents.active():
            pins[it.device] = GOAL_CLASS[it.goal]
        from ..config import DEVICES
        dev_of = {ip: name for name, pair in DEVICES.items() for ip in pair}
        for f in self.observer.snapshot():
            d = f.as_dict()
            if d["system"]:
                continue
            # 1) the classifier's own decision (made once per flow, after the feature window)
            if f.base_src in ("pending", "onset") and self.observer.window_ready(f, now):
                cut = next((i for i, t in enumerate(f.times) if t - f.first > self.cfg.classify_window_s), len(f.times))
                feat = compute_features(f.times[:cut], f.sizes[:cut], f.dirs[:cut], f.key[0] == "udp",
                                        self.observer.port_of_interest(f) in _well_known(), self.cfg.classify_window_s)
                f.times, f.sizes, f.dirs = [], [], []  # features computed once; release the samples
                f.base_cls, f.base_conf, f.base_src = self.classifier.classify(
                    feat, self.observer.port_of_interest(f), self.cfg.tau)
                self.class_log.append({"key": f.key, "cls": f.base_cls, "conf": f.base_conf, "src": f.base_src,
                                       "t": now - f.first})
            elif f.base_src == "pending" and f.rate_down_mbps > self.cfg.onset_mbps:
                f.base_cls, f.base_conf, f.base_src = "bulk", None, "onset"
            # 2) effective class: user override > active intent pin > classifier
            new_cls, conf, src = f.base_cls, f.base_conf, f.base_src
            pin = pins.get(dev_of.get(f.key[1], ""))
            if f.id in self.overrides:
                new_cls, conf, src = self.overrides[f.id], None, "override"
            elif pin and f.key[0] == "udp" and f.base_cls in ("unknown", "call", "gaming"):
                new_cls, src = pin, f"{f.base_src}+intent"
            if (new_cls, src) != (f.cls, f.source):
                f.history.append({"t": round(now, 2), "class": new_cls, "conf": conf, "source": src})
                f.cls, f.conf, f.source = new_cls, conf, src
                if src != "pending":
                    self.events.add("flow.classified", "classifier", {"flow": f.id, "class": new_cls,
                                                                      "confidence": conf, "source": src})
            mark = CLASS_MARK[f.cls]
            if f.applied_mark != mark:
                if self.enforcer.set_flow_mark(f.key, mark):
                    f.applied_mark = mark

    # ------------------------------------------------------------------ policy changes
    def submit_policy_change(self, reason: str, intent_id: str | None = None, plan: dict | None = None,
                             measure: bool = True) -> None:
        """Run a verified change on a worker thread so the control loop keeps probing."""
        def work():
            with self.verifying:
                p = plan or self._plan()
                res = verified_change(self.enforcer, p, self.events, self.samples_since, self.cfg.verify_window_s,
                                      self.cfg.noise_band_ms, reason, intent_id, measure=measure)
                self.verifications.append(res)
        threading.Thread(target=work, daemon=True, name="verify").start()

    def create_intent(self, device: str, goal: str, ttl_min: float, bandwidth_mbps: float | None = None):
        if not self.classifying:
            raise RuntimeError(f"intents are not part of the '{self.arm}' arm")
        it = self.intents.request(device, goal, ttl_min, self.estimator.shaper_mbps, bandwidth_mbps)
        self.events.add(f"intent.{it.state}", "intents", it.as_dict(), intent_id=it.id)
        if it.state == "active":
            self.submit_policy_change(f"lease {it.id} activated: {goal} for {device}", it.id)
        return it

    def revoke_intent(self, iid: str):
        it = self.intents.revoke(iid)
        if it and it.state == "revoked":
            self.events.add("intent.revoked", "intents", it.as_dict(), intent_id=iid)
            self.submit_policy_change(f"lease {iid} revoked: restore baseline", iid)
        return it

    def override_flow(self, flow_id: str, cls: str):
        from ..config import CLASSES
        if cls not in CLASSES:
            raise ValueError(f"class must be one of {CLASSES}")
        f = self.observer.get(flow_id) if self.observer else None
        if not f:
            raise KeyError(flow_id)
        self.overrides[flow_id] = cls
        f.override = cls
        self.events.add("flow.override", "classifier", {"flow": flow_id, "class": cls})

    # ------------------------------------------------------------------ state for API / runner
    def state(self) -> dict:
        now = time.time()
        return {
            "arm": self.arm, "started": self.started, "uptime_s": now - (self.started or now),
            "estimator": self.estimator.as_dict() if self.adaptive else None,
            "plan": self.enforcer.current, "verifying": self.verifying.locked(),
            "intents": [i.as_dict(now) for i in self.intents.all()],
            "load_ratio": round(self.load_ratio, 3), "dl_mbps": round(self.dl_mbps, 2),
            "cpu_pct": round(float(np.mean(self.cpu_samples[-5:])), 2) if self.cpu_samples else None,
            "bottleneck": topology.bottleneck(),
        }

    def flows(self) -> list[dict]:
        return [f.as_dict() for f in self.observer.snapshot()] if self.observer else []


def _well_known():
    from .observer import WELL_KNOWN
    return WELL_KNOWN
