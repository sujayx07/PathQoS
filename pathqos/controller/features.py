"""Flow features computed from packet sizes, times and directions only. No payload is used."""
from __future__ import annotations

import numpy as np

FEATURES = [
    "proto_udp", "down_size_mean", "down_size_std", "down_size_p10", "down_size_p50", "down_size_p90",
    "frac_small", "up_down_byte_ratio", "pkt_rate", "down_mbps", "iat_cv", "idle_frac", "bin_cv",
    "port_well_known",
]


def compute(times: list[float], sizes: list[int], dirs: list[int], proto_udp: bool,
            port_well_known: bool, window_s: float) -> np.ndarray:
    """dirs: +1 = downstream (to the home), -1 = upstream."""
    t = np.asarray(times, dtype=float)
    s = np.asarray(sizes, dtype=float)
    d = np.asarray(dirs, dtype=int)
    if len(t) < 2:
        return np.zeros(len(FEATURES))
    t = t - t[0]
    span = max(window_s, 1e-3)
    down = s[d > 0]
    up = s[d < 0]
    ds = down if len(down) else np.array([0.0])
    iat = np.diff(t)
    iat_cv = float(iat.std() / iat.mean()) if len(iat) and iat.mean() > 0 else 0.0
    bins = np.histogram(t, bins=max(1, int(span / 0.1)), range=(0, span), weights=s)[0]
    idle = float((bins == 0).mean())
    bin_cv = float(bins.std() / bins.mean()) if bins.mean() > 0 else 0.0
    return np.array([
        1.0 if proto_udp else 0.0,
        ds.mean(), ds.std(), np.percentile(ds, 10), np.percentile(ds, 50), np.percentile(ds, 90),
        float((s < 200).mean()),
        float(up.sum() / max(down.sum(), 1.0)),
        len(t) / span,
        down.sum() * 8 / span / 1e6,
        min(iat_cv, 50.0), idle, min(bin_cv, 50.0),
        1.0 if port_well_known else 0.0,
    ])
