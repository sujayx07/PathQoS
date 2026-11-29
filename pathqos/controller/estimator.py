"""C3 Capacity Estimator: delay-based bottleneck rate tracking (after cake-autorate's approach).

A probe flow crosses the emulated ISP queue. If the shaper rate is above the true
line rate, the queue forms at the ISP and probe delay rises; the estimator then
backs off multiplicatively. With low delay and high load it probes upward.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field

from ..config import Config


@dataclass
class Estimator:
    cfg: Config
    estimate_mbps: float = 0.0
    plan_mbps: float | None = None
    baseline_ms: float | None = None
    state: str = "steady"
    over_count: int = 0
    last_change: float = 0.0
    last_increase: float = 0.0
    last_decrease: float = 0.0
    fail_streak: int = 0
    up_streak: int = 0
    changes: list = field(default_factory=list)
    last_reason: str = "initial estimate"
    last_delay_ms: float | None = None

    def __post_init__(self):
        if not self.estimate_mbps:
            self.estimate_mbps = min(self.cfg.static_rate_mbps / self.cfg.shape_pct, self.cfg.max_rate_mbps)

    @property
    def shaper_mbps(self) -> float:
        return round(max(self.cfg.min_rate_mbps, min(self.cfg.max_rate_mbps, self.estimate_mbps * self.cfg.shape_pct)), 2)

    def _clamp(self, v: float) -> float:
        lo = self.cfg.min_rate_mbps / self.cfg.shape_pct
        hi = self.cfg.max_rate_mbps / self.cfg.shape_pct
        if self.plan_mbps:
            hi = min(hi, self.plan_mbps)  # a line rarely runs faster than the subscribed plan
        return max(lo, min(hi, v))

    def update(self, delay_ms: float, load_ratio: float, now: float | None = None,
               achieved_mbps: float | None = None) -> bool:
        """Feed one probe sample. Returns True if the estimate changed.

        achieved_mbps is the rate the shaper actually delivered. While a queue is building
        downstream, delivery is limited by the true bottleneck, so it is a direct estimate.
        """
        now = now or time.time()
        c = self.cfg
        self.last_delay_ms = delay_ms
        if self.baseline_ms is None:
            self.baseline_ms = delay_ms
        a = c.baseline_alpha_down if delay_ms < self.baseline_ms else c.baseline_alpha_up
        self.baseline_ms += a * (delay_ms - self.baseline_ms)
        rise = delay_ms - self.baseline_ms
        cooled = (now - self.last_change) * 1000 >= c.cooldown_ms

        if rise > c.delay_thresh_ms:
            self.over_count += 1
        else:
            self.over_count = 0

        if self.over_count >= c.confirm_samples and cooled:
            old = self.estimate_mbps
            target = self.estimate_mbps * c.dec_factor
            basis = f"x{c.dec_factor}"
            if achieved_mbps and achieved_mbps > c.min_rate_mbps and achieved_mbps * 0.95 < target:
                target, basis = achieved_mbps * 0.95, f"delivered rate {achieved_mbps:.1f} Mbps x0.95"
            self.estimate_mbps = self._clamp(target)
            self.over_count = 0
            # An upward probe that overshot soon gets a longer hold next time (exponential back-off).
            self.fail_streak = min(self.fail_streak + 1, 4) if now - self.last_increase < 4.0 else 0
            self.up_streak = 0
            self.last_decrease = now
            self.state = "backing off"
            self.last_reason = (f"probe delay {rise:.1f} ms above baseline for {c.confirm_samples} samples "
                                f"in a row; estimate {old:.1f} -> {self.estimate_mbps:.1f} Mbps ({basis})")
            return self._record(now, old)

        hold_ms = min(c.hold_after_decrease_ms * (2 ** self.fail_streak), 12000)
        held = (now - self.last_decrease) * 1000 < hold_ms
        if (rise < c.delay_thresh_ms / 3 and load_ratio >= c.load_for_increase and not held
                and (now - self.last_increase) * 1000 >= c.inc_interval_ms and cooled):
            old = self.estimate_mbps
            # Successive successful probes grow the step (5 %, 10 %, 20 %, max 25 %) so a restored
            # line is found in seconds; any back-off resets it.
            step = min((c.inc_factor - 1) * (2 ** min(self.up_streak, 3)), 0.25)
            self.estimate_mbps = self._clamp(self.estimate_mbps * (1 + step))
            self.up_streak += 1
            if now - self.last_decrease > 10.0:
                self.fail_streak = 0
            self.last_increase = now
            if self.estimate_mbps != old:
                self.state = "probing up"
                self.last_reason = (f"load {load_ratio:.0%} of shaper with low delay ({rise:.1f} ms); "
                                    f"estimate {old:.1f} -> {self.estimate_mbps:.1f} Mbps")
                self.last_change = now - c.cooldown_ms / 1000  # increases don't block a following decrease
                return self._record(now, old, cooldown=False)
        elif rise < c.delay_thresh_ms / 3:
            self.state = "steady"
        return False

    def _record(self, now: float, old: float, cooldown: bool = True) -> bool:
        if cooldown:
            self.last_change = now
        self.changes.append((now, old, self.estimate_mbps))
        self.changes = self.changes[-500:]
        return True

    def changes_per_minute(self, now: float | None = None) -> float:
        now = now or time.time()
        return float(sum(1 for t, _, _ in self.changes if now - t <= 60))

    def as_dict(self) -> dict:
        return {"estimate_mbps": round(self.estimate_mbps, 2), "shaper_mbps": self.shaper_mbps,
                "baseline_ms": round(self.baseline_ms, 2) if self.baseline_ms is not None else None,
                "last_delay_ms": round(self.last_delay_ms, 2) if self.last_delay_ms is not None else None,
                "state": self.state, "last_reason": self.last_reason,
                "changes_per_min": self.changes_per_minute()}
