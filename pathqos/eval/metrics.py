"""Metric definitions used by the experiment runner and the report.

late packet      arrives after its playout deadline (100 ms one-way for calls, 50 ms RTT/2 for games) or is lost
voice MOS        ITU-T G.107 E-model estimate (G.711 + PLC assumptions), not a listening test
Jain's index     (sum x)^2 / (n * sum x^2); "demand-normalised" divides each x by its fair share
"""
from __future__ import annotations

import csv
import math

import numpy as np

CALL_DEADLINE_MS = 100.0
GAME_DEADLINE_MS = 50.0


def read_rows(path: str) -> list[dict]:
    try:
        with open(path) as fh:
            return [{k: int(v) for k, v in r.items()} for r in csv.DictReader(fh)]
    except FileNotFoundError:
        return []


def owd_series(rows: list[dict], t0: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return (send time relative to t0 in s, delay in ms, sequence numbers)."""
    if not rows:
        return np.array([]), np.array([]), np.array([], dtype=int)
    send = np.array([r["send_ns"] for r in rows], dtype=float) / 1e9 - t0
    owd = np.array([(r["recv_ns"] - r["send_ns"]) / 1e6 for r in rows])
    seq = np.array([r["seq"] for r in rows], dtype=int)
    return send, owd, seq


def late_fraction(send_t, delay_ms, seq, deadline_ms: float, t_lo: float, t_hi: float) -> float | None:
    """Late-or-lost share of packets sent in [t_lo, t_hi). Losses are gaps in the sequence numbers."""
    m = (send_t >= t_lo) & (send_t < t_hi)
    got = int(m.sum())
    if got == 0:
        return None
    s = seq[m]
    expected = max(got, int(s.max() - s.min() + 1))
    late = int((delay_ms[m] > deadline_ms).sum())
    return (late + expected - got) / expected


def e_model_mos(one_way_ms: float, loss_frac: float) -> float:
    """Simplified ITU-T G.107: R = 93.2 - Id - Ie_eff, with a 40 ms jitter buffer + 20 ms codec delay."""
    d = one_way_ms + 60.0
    i_d = 0.024 * d + (0.11 * (d - 177.3) if d > 177.3 else 0.0)
    ie, bpl = 0.0, 25.1
    ppl = 100 * loss_frac
    ie_eff = ie + (95 - ie) * ppl / (ppl + bpl)
    r = max(0.0, min(100.0, 93.2 - i_d - ie_eff))
    return round(1 + 0.035 * r + r * (r - 60) * (100 - r) * 7e-6, 3)


def jain(xs) -> float | None:
    x = np.asarray([v for v in xs if v is not None], dtype=float)
    if len(x) == 0 or (x ** 2).sum() == 0:
        return None
    return float(x.sum() ** 2 / (len(x) * (x ** 2).sum()))


def demand_normalised_jain(throughputs: dict, demands: dict, capacity: float) -> float | None:
    """Max-min fair share per flow, then Jain's index on throughput / fair share (capped at 1)."""
    names = list(throughputs)
    remaining, left = capacity, set(names)
    share = {}
    while left:
        eq = remaining / len(left)
        sat = {n for n in left if demands[n] <= eq}
        if not sat:
            for n in left:
                share[n] = eq
            break
        for n in sat:
            share[n] = demands[n]
            remaining -= demands[n]
        left -= sat
    return jain([min(1.0, throughputs[n] / share[n]) if share[n] > 0 else None for n in names])


def rolling_p95(send_t, delay_ms, step=0.5, win=1.0):
    if len(send_t) == 0:
        return [], []
    ts = np.arange(send_t.min(), send_t.max(), step)
    out_t, out_v = [], []
    for t in ts:
        m = (send_t >= t) & (send_t < t + win)
        if m.sum() >= 3:
            out_t.append(float(t + win))
            out_v.append(float(np.percentile(delay_ms[m], 95)))
    return out_t, out_v


def recovery_time(send_t, delay_ms, t_event: float, t_end: float, target_ms: float, hold_s: float = 5.0):
    """Seconds from t_event until rolling 1 s p95 stays below target for hold_s. None = did not recover."""
    rt, rv = rolling_p95(send_t, delay_ms)
    pts = [(t, v) for t, v in zip(rt, rv) if t_event <= t <= t_end]
    for i, (t, v) in enumerate(pts):
        if v < target_ms and all(vv < target_ms for tt, vv in pts[i:] if tt <= t + hold_s):
            if pts[-1][0] - t >= hold_s or t + hold_s > t_end:
                return round(max(0.0, t - t_event), 2)
    return None


def pct(xs, q):
    xs = [x for x in xs if x is not None and not (isinstance(x, float) and math.isnan(x))]
    return float(np.percentile(xs, q)) if xs else None
