"""Verifier: snapshot -> apply -> read back -> measure -> commit or roll back.

Rollback needs the windowed p95 of interactive delay to exceed the pre-change p95 by
more than the noise band; a single noisy sample cannot trigger it.
"""
from __future__ import annotations

import itertools
import time
from typing import Callable

import numpy as np

from .enforcer import Enforcer
from .events import EventLog
from .policy import validate_plan

_pids = itertools.count(1)


def p95(xs) -> float | None:
    return float(np.percentile(xs, 95)) if len(xs) >= 5 else None


def verified_change(enforcer: Enforcer, plan: dict, events: EventLog, samples_since: Callable[[float], list],
                    window_s: float, noise_band_ms: float, reason: str, intent_id: str | None = None,
                    measure: bool = True, sleep=time.sleep) -> dict:
    cfg = enforcer.cfg
    pid = f"P-{int(time.time())}-{next(_pids)}"
    result = {"policy_id": pid, "reason": reason, "plan": plan, "steps": [], "outcome": None}

    def step(name, ok, **detail):
        result["steps"].append({"step": name, "ok": ok, "t": time.time(), **detail})
        events.add(f"policy.{name}", "verifier", {"ok": ok, "reason": reason, **detail}, intent_id, pid)

    errs = validate_plan(plan, cfg)
    if errs:
        step("rejected", False, violations=errs)
        result["outcome"] = "rejected"
        return result

    t_pre = time.time()
    pre = p95([d for _, d in samples_since(t_pre - window_s)])
    snap = enforcer.snapshot()
    step("snapshot", True, hash=snap["hash"], pre_p95_ms=pre)
    t0 = time.time()
    try:
        cmds = enforcer.apply(plan)
        step("apply", True, commands=[" ".join(["tc"] + c) for c in cmds][:24])
    except Exception as e:  # application failed part-way: restore the previous configuration
        step("apply", False, error=str(e)[:300])
        ok, probs = enforcer.restore(snap)
        step("rolled_back", ok, trigger="apply failed", restored_hash=snap["hash"], readback_problems=probs,
             duration_ms=round((time.time() - t0) * 1000, 1))
        result["outcome"] = "rolled_back"
        return result

    ok, probs = enforcer.readback(plan)
    step("readback", ok, problems=probs)
    if not ok:
        ok2, probs2 = enforcer.restore(snap)
        step("rolled_back", ok2, trigger="read-back mismatch", restored_hash=snap["hash"], readback_problems=probs2,
             duration_ms=round((time.time() - t0) * 1000, 1))
        result["outcome"] = "rolled_back"
        return result

    if not measure or pre is None:
        step("committed", True, note="no pre-change baseline; committed on read-back" if pre is None else "read-back only")
        result["outcome"] = "committed"
        return result

    t_apply = time.time()
    sleep(window_s)
    post_samples = [d for t, d in samples_since(t_apply) if t >= t_apply]
    post = p95(post_samples)
    detect_ms = round((time.time() - t_apply) * 1000, 1)
    if post is not None and post > pre + noise_band_ms:
        step("verify", False, pre_p95_ms=round(pre, 2), post_p95_ms=round(post, 2), noise_band_ms=noise_band_ms,
             window_s=window_s, samples=len(post_samples))
        t_r = time.time()
        ok2, probs2 = enforcer.restore(snap)
        step("rolled_back", ok2, trigger="interactive p95 worse than noise band", restored_hash=snap["hash"],
             readback_problems=probs2, detect_ms=detect_ms, restore_ms=round((time.time() - t_r) * 1000, 1))
        result["outcome"] = "rolled_back"
    else:
        step("verify", True, pre_p95_ms=round(pre, 2), post_p95_ms=None if post is None else round(post, 2),
             noise_band_ms=noise_band_ms, window_s=window_s, samples=len(post_samples))
        step("committed", True, hash=enforcer.snapshot()["hash"])
        result["outcome"] = "committed"
    return result
