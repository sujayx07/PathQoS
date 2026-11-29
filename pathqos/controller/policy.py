"""C4 Policy engine: intent leases with admission control, and a pure-function plan builder."""
from __future__ import annotations

import itertools
import threading
import time
from dataclasses import dataclass, field, asdict

from ..config import DEVICES, Config

GOAL_CLASS = {"work-call": "call", "gaming": "gaming", "streaming": "streaming"}
HTB_CLASSES = {  # name: (classid, prio)
    "interactive": ("1:10", 0),
    "streaming": ("1:20", 1),
    "besteffort": ("1:30", 2),
    "bulk": ("1:40", 3),
}
CLASS_TO_HTB = {"call": "interactive", "gaming": "interactive", "streaming": "streaming",
                "bulk": "bulk", "unknown": "besteffort"}
_ids = itertools.count(1)


@dataclass
class Intent:
    id: str
    device: str
    goal: str
    ttl_min: float
    created: float
    expires: float
    state: str
    reserved_mbps: float
    decision: str
    reason: str = ""
    history: list = field(default_factory=list)

    def as_dict(self, now: float | None = None) -> dict:
        d = asdict(self)
        d["remaining_s"] = max(0.0, self.expires - (now or time.time())) if self.state == "active" else 0.0
        d["class"] = GOAL_CLASS.get(self.goal)
        return d


class IntentManager:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.intents: dict[str, Intent] = {}
        self.lock = threading.Lock()

    def active(self) -> list[Intent]:
        with self.lock:
            return [i for i in self.intents.values() if i.state == "active"]

    def reserve_for(self, goal: str) -> float:
        return {"work-call": self.cfg.call_reserve_mbps, "gaming": self.cfg.gaming_reserve_mbps,
                "streaming": 8.0}[goal]

    def request(self, device: str, goal: str, ttl_min: float, shaper_mbps: float,
                bandwidth_mbps: float | None = None, now: float | None = None) -> Intent:
        """Requested -> Validated -> Active, or Rejected with a reason. Downgrades when partly admissible."""
        now = now or time.time()
        iid = f"L-{next(_ids):04d}"
        want = float(bandwidth_mbps) if bandwidth_mbps else self.reserve_for(goal) if goal in GOAL_CLASS else 0.0
        it = Intent(iid, device, goal, ttl_min, now, now + ttl_min * 60, "requested", 0.0, "pending")
        it.history.append((now, "requested"))

        def reject(reason: str) -> Intent:
            it.state, it.decision, it.reason = "rejected", "rejected", reason
            it.history.append((now, "rejected"))
            with self.lock:
                self.intents[iid] = it
            return it

        if device not in DEVICES:
            return reject(f"unknown device '{device}'; known devices: {', '.join(DEVICES)}")
        if goal not in GOAL_CLASS:
            return reject(f"unknown goal '{goal}'; supported: {', '.join(GOAL_CLASS)}")
        if not (0 < ttl_min <= self.cfg.max_ttl_min):
            return reject(f"TTL must be between 0 and {self.cfg.max_ttl_min} minutes")
        if want <= 0 or want > self.cfg.max_rate_mbps:
            return reject("requested bandwidth out of range")
        active = self.active()
        if len(active) >= self.cfg.max_leases:
            return reject(f"at most {self.cfg.max_leases} leases may be active at once")
        cap = self.cfg.max_reserved_pct * shaper_mbps
        used = sum(i.reserved_mbps for i in active)
        free = cap - used
        it.history.append((now, "validated"))
        if free >= want:
            it.reserved_mbps, it.decision = want, "admitted"
            it.reason = f"reserved {want:.1f} Mbps of {cap:.1f} Mbps priority budget"
        elif free >= 1.0:
            it.reserved_mbps, it.decision = round(free, 2), "downgraded"
            it.reason = (f"only {free:.1f} of the requested {want:.1f} Mbps fits the priority budget "
                         f"({self.cfg.max_reserved_pct:.0%} of the {shaper_mbps:.1f} Mbps shaper)")
        else:
            return reject(f"priority budget exhausted: {used:.1f} of {cap:.1f} Mbps already reserved")
        it.state = "active"
        it.history.append((now, "active"))
        with self.lock:
            self.intents[iid] = it
        return it

    def revoke(self, iid: str, now: float | None = None) -> Intent | None:
        with self.lock:
            it = self.intents.get(iid)
            if it and it.state == "active":
                it.state = "revoked"
                it.history.append((now or time.time(), "revoked"))
            return it

    def extend(self, iid: str, minutes: float, now: float | None = None) -> Intent:
        now = now or time.time()
        with self.lock:
            it = self.intents.get(iid)
            if not it or it.state != "active":
                raise ValueError("only active leases can be extended")
            new_total = (it.expires - it.created) / 60 + minutes
            if minutes <= 0 or new_total > self.cfg.max_ttl_min:
                raise ValueError(f"total lease time may not exceed {self.cfg.max_ttl_min} minutes")
            it.expires += minutes * 60
            it.ttl_min = round(new_total, 2)
            it.history.append((now, f"extended +{minutes} min"))
            return it

    def tick(self, now: float | None = None) -> list[Intent]:
        """Expire leases whose TTL has passed. Returns the leases that just expired."""
        now = now or time.time()
        expired = []
        with self.lock:
            for it in self.intents.values():
                if it.state == "active" and now >= it.expires:
                    it.state = "expired"
                    it.history.append((now, "expired"))
                    expired.append(it)
        return expired

    def all(self) -> list[Intent]:
        with self.lock:
            return sorted(self.intents.values(), key=lambda i: i.created, reverse=True)


def build_plan(mode: str, rate_dl: float, rate_ul: float, cfg: Config, intents: list[Intent] | None = None) -> dict:
    """Pure function: shaper rates + active leases -> enforcement plan."""
    plan = {"mode": mode, "rate_dl": round(rate_dl, 2), "rate_ul": round(rate_ul, 2),
            "intents": [i.id for i in (intents or [])]}
    if mode != "htb":
        return plan
    plan["classes"] = {
        "dl": _class_rates(rate_dl, cfg, intents or []),
        "ul": _class_rates(rate_ul, cfg, intents or []),
    }
    return plan


def _class_rates(R: float, cfg: Config, intents: list[Intent]) -> dict:
    reserve = {"interactive": 0.0, "streaming": 0.0}
    for i in intents:
        reserve[CLASS_TO_HTB[GOAL_CLASS[i.goal]]] += i.reserved_mbps
    bulk = cfg.bulk_floor_pct * R
    inter = min(max(min(2.0, 0.1 * R), reserve["interactive"]), cfg.max_reserved_pct * R)
    stream = min(max(0.25 * R, reserve["streaming"]), R - inter - bulk - 0.05 * R)
    be = max(0.05 * R, R - inter - bulk - stream)
    rates = {"interactive": inter, "streaming": stream, "besteffort": be, "bulk": bulk}
    return {k: {"classid": HTB_CLASSES[k][0], "prio": HTB_CLASSES[k][1], "rate_mbps": round(v, 3),
                "ceil_mbps": round(R, 3)} for k, v in rates.items()}


def validate_plan(plan: dict, cfg: Config) -> list[str]:
    """Safety shield: returns a list of violations (empty = safe to apply)."""
    errs = []
    if plan.get("mode") not in ("fifo", "cake", "htb"):
        errs.append(f"unsupported mode {plan.get('mode')!r}")
        return errs
    for key in ("rate_dl", "rate_ul"):
        v = plan.get(key)
        if plan["mode"] != "fifo" and (not isinstance(v, (int, float)) or not cfg.min_rate_mbps <= v <= cfg.max_rate_mbps):
            errs.append(f"{key}={v} outside [{cfg.min_rate_mbps}, {cfg.max_rate_mbps}] Mbps")
    if plan["mode"] == "htb" and not errs:
        for d, R in (("dl", plan["rate_dl"]), ("ul", plan["rate_ul"])):
            cls = plan.get("classes", {}).get(d)
            if not cls or set(cls) != set(HTB_CLASSES):
                errs.append(f"{d}: class set must be {sorted(HTB_CLASSES)}")
                continue
            total = sum(c["rate_mbps"] for c in cls.values())
            if total > R * 1.001:
                errs.append(f"{d}: guaranteed rates {total:.2f} exceed shaper {R:.2f} Mbps")
            if cls["bulk"]["rate_mbps"] + 1e-9 < cfg.bulk_floor_pct * R:
                errs.append(f"{d}: bulk floor below {cfg.bulk_floor_pct:.0%}")
            for name, c in cls.items():
                if c["rate_mbps"] <= 0 or c["ceil_mbps"] > R * 1.001:
                    errs.append(f"{d}/{name}: rate must be > 0 and ceil <= shaper")
    return errs
