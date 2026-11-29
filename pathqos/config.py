"""Runtime configuration. Defaults live here; configs/pathqos.yaml may override any field."""
from __future__ import annotations

import os
from dataclasses import dataclass, field, asdict, fields
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
STATE_DIR = Path(os.environ.get("PATHQOS_STATE", "/var/lib/pathqos"))
RUN_DIR = Path(os.environ.get("PATHQOS_RUN", "/run/pathqos"))
RESULTS_DIR = ROOT / "results"

NS_CLIENT, NS_ROUTER, NS_ISP, NS_SERVER = "pq-client", "pq-router", "pq-isp", "pq-server"
NAMESPACES = (NS_CLIENT, NS_ROUTER, NS_ISP, NS_SERVER)

LAN_IF, WAN_IF = "r-lan", "r-wan"          # router interfaces
ISP_RIF, ISP_SIF = "i-r", "i-s"            # ISP side facing router / server
CLIENT_IF, SERVER_IF = "c0", "s0"

SERVER_V4, SERVER_V6 = "10.10.3.2", "fd00:3::2"
CDN_V4, CDN_V6 = "10.10.3.3", "fd00:3::3"   # second server address for video streaming

# Home devices are extra addresses on the client namespace so intents and fairness can be per device.
DEVICES = {
    "laptop":   ("10.10.1.10", "fd00:1::10"),
    "tv-1":     ("10.10.1.21", "fd00:1::21"),
    "tv-2":     ("10.10.1.22", "fd00:1::22"),
    "tv-3":     ("10.10.1.23", "fd00:1::23"),
    "console":  ("10.10.1.30", "fd00:1::30"),
    "desktop":  ("10.10.1.40", "fd00:1::40"),
}

CLASSES = ("call", "gaming", "streaming", "bulk", "unknown")
CLASS_MARK = {"unknown": 0, "call": 1, "gaming": 2, "streaming": 3, "bulk": 4}
MARK_CLASS = {v: k for k, v in CLASS_MARK.items()}
PROBE_PORT = 7777


@dataclass
class Config:
    # Emulated ISP link
    link_dl_mbps: float = 100.0
    link_ul_mbps: float = 20.0
    modem_buffer_bytes: int = 2_000_000
    base_delay_ms: float = 10.0

    # Shaper bounds
    min_rate_mbps: float = 5.0
    max_rate_mbps: float = 200.0
    shape_pct: float = 0.92
    static_rate_mbps: float = 95.0
    ul_shape_mbps: float = 18.0
    safe_rate_mbps: float = 15.0

    # Capacity estimator
    probe_interval_ms: int = 50
    delay_thresh_ms: float = 15.0
    confirm_samples: int = 4
    dec_factor: float = 0.75
    inc_factor: float = 1.05
    inc_interval_ms: int = 1000
    load_for_increase: float = 0.75
    cooldown_ms: int = 600
    hold_after_decrease_ms: int = 3000
    baseline_alpha_down: float = 0.2
    baseline_alpha_up: float = 0.005

    # Classification
    tau: float = 0.75
    classify_window_s: float = 3.0
    onset_mbps: float = 8.0

    # Policy / intents
    max_reserved_pct: float = 0.6
    bulk_floor_pct: float = 0.10
    max_ttl_min: int = 240
    max_leases: int = 4
    call_reserve_mbps: float = 4.0
    gaming_reserve_mbps: float = 1.0

    # Verification / safety
    verify_window_s: float = 2.0
    noise_band_ms: float = 5.0
    watchdog_timeout_s: float = 1.5
    heartbeat_interval_s: float = 0.25

    api_host: str = "127.0.0.1"
    api_port: int = 8000

    def to_dict(self) -> dict:
        return asdict(self)

    def update(self, values: dict) -> "Config":
        known = {f.name: f.type for f in fields(self)}
        for k, v in values.items():
            if k not in known:
                raise ValueError(f"unknown setting: {k}")
            cur = getattr(self, k)
            setattr(self, k, type(cur)(v))
        self.validate()
        return self

    def validate(self) -> None:
        if not (0 < self.min_rate_mbps < self.max_rate_mbps <= 10_000):
            raise ValueError("rate bounds must satisfy 0 < min < max <= 10000")
        if not (0 < self.shape_pct <= 1):
            raise ValueError("shape_pct must be in (0, 1]")
        if not (0 < self.dec_factor < 1 and self.inc_factor > 1):
            raise ValueError("dec_factor must be < 1 and inc_factor > 1")
        if not (0 < self.tau < 1):
            raise ValueError("tau must be in (0, 1)")
        if not (0 <= self.bulk_floor_pct < 0.5 and 0 < self.max_reserved_pct < 1):
            raise ValueError("bulk_floor_pct must be in [0, 0.5) and max_reserved_pct in (0, 1)")
        if self.bulk_floor_pct + self.max_reserved_pct > 0.95:
            raise ValueError("bulk floor plus reserved priority cannot exceed 95 % of the link")
        if self.confirm_samples < 1 or self.probe_interval_ms < 10:
            raise ValueError("confirm_samples >= 1 and probe_interval_ms >= 10")


def load_config(path: Path | None = None) -> Config:
    cfg = Config()
    path = path or ROOT / "configs" / "pathqos.yaml"
    if path.exists():
        data = yaml.safe_load(path.read_text()) or {}
        cfg.update(data)
    cfg.validate()
    return cfg
