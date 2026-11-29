"""Four-namespace testbed: client -> router -> emulated ISP -> server.

The ISP namespace is the emulated bottleneck: TBF with a deep buffer models a
modem whose queue PathQoS cannot manage directly. Everything here is emulation.
"""
from __future__ import annotations

import json
import os

from ..config import (CDN_V4, CDN_V6, CLIENT_IF, DEVICES, ISP_RIF, ISP_SIF, LAN_IF, NAMESPACES, NS_CLIENT, NS_ISP,
                      NS_ROUTER, NS_SERVER, SERVER_IF, SERVER_V4, SERVER_V6, WAN_IF, Config)
from ..sysexec import run

LINKS = [
    (NS_CLIENT, CLIENT_IF, NS_ROUTER, LAN_IF),
    (NS_ROUTER, WAN_IF, NS_ISP, ISP_RIF),
    (NS_ISP, ISP_SIF, NS_SERVER, SERVER_IF),
]

ADDRS = {
    (NS_CLIENT, CLIENT_IF): ["10.10.1.2/24", "fd00:1::2/64"],
    (NS_ROUTER, LAN_IF): ["10.10.1.1/24", "fd00:1::1/64"],
    (NS_ROUTER, WAN_IF): ["10.10.2.1/24", "fd00:2::1/64"],
    (NS_ISP, ISP_RIF): ["10.10.2.2/24", "fd00:2::2/64"],
    (NS_ISP, ISP_SIF): ["10.10.3.1/24", "fd00:3::1/64"],
    (NS_SERVER, SERVER_IF): [f"{SERVER_V4}/24", f"{SERVER_V6}/64", f"{CDN_V4}/24", f"{CDN_V6}/64"],
}

_state = {"dl_mbps": None, "ul_mbps": None}


def exists() -> bool:
    out = run(["ip", "netns", "list"], quiet=True).stdout
    names = {line.split()[0] for line in out.splitlines() if line.strip()}
    return all(ns in names for ns in NAMESPACES)


def down() -> None:
    for ns in NAMESPACES:
        run(["ip", "netns", "del", ns], check=False, quiet=True)
    _state.update(dl_mbps=None, ul_mbps=None)


def _sysctl(ns: str, key: str, val: str) -> None:
    run(["sysctl", "-qw", f"{key}={val}"], ns=ns)


def up(cfg: Config) -> None:
    down()
    for ns in NAMESPACES:
        run(["ip", "netns", "add", ns])
        run(["ip", "link", "set", "lo", "up"], ns=ns)
        _sysctl(ns, "net.ipv6.conf.all.disable_ipv6", "0")
        _sysctl(ns, "net.ipv6.conf.default.accept_dad", "0")
    for a_ns, a_if, b_ns, b_if in LINKS:
        run(["ip", "link", "add", "name", a_if, "netns", a_ns, "type", "veth", "peer", "name", b_if, "netns", b_ns])
    for (ns, dev), addrs in ADDRS.items():
        _sysctl(ns, f"net.ipv6.conf.{dev}.accept_dad", "0")
        for a in addrs:
            run(["ip", "addr", "add", a, "dev", dev], ns=ns)
        run(["ip", "link", "set", "dev", dev, "up"], ns=ns)
        # Large GSO/GRO super-packets would make TBF and per-packet delay meaningless.
        run(["ethtool", "-K", dev, "gro", "off", "gso", "off", "tso", "off"], ns=ns, check=False, quiet=True)
    for v4, v6 in DEVICES.values():
        run(["ip", "addr", "add", f"{v4}/24", "dev", CLIENT_IF], ns=NS_CLIENT)
        run(["ip", "addr", "add", f"{v6}/64", "dev", CLIENT_IF, "nodad"], ns=NS_CLIENT)
    for ns in (NS_ROUTER, NS_ISP):
        _sysctl(ns, "net.ipv4.ip_forward", "1")
        _sysctl(ns, "net.ipv6.conf.all.forwarding", "1")
    run(["ip", "route", "add", "default", "via", "10.10.1.1"], ns=NS_CLIENT)
    run(["ip", "-6", "route", "add", "default", "via", "fd00:1::1"], ns=NS_CLIENT)
    run(["ip", "route", "add", "default", "via", "10.10.3.1"], ns=NS_SERVER)
    run(["ip", "-6", "route", "add", "default", "via", "fd00:3::1"], ns=NS_SERVER)
    run(["ip", "route", "add", "10.10.3.0/24", "via", "10.10.2.2"], ns=NS_ROUTER)
    run(["ip", "-6", "route", "add", "fd00:3::/64", "via", "fd00:2::2"], ns=NS_ROUTER)
    run(["ip", "route", "add", "10.10.1.0/24", "via", "10.10.2.1"], ns=NS_ISP)
    run(["ip", "-6", "route", "add", "fd00:1::/64", "via", "fd00:2::1"], ns=NS_ISP)

    # Downlink base delay on the server side, uplink base delay inside the ISP before its shaper.
    run(["tc", "qdisc", "replace", "dev", SERVER_IF, "root", "netem", "delay", f"{cfg.base_delay_ms}ms",
         "limit", "100000"], ns=NS_SERVER)
    run(["tc", "qdisc", "replace", "dev", ISP_SIF, "root", "handle", "1:", "netem", "delay",
         f"{cfg.base_delay_ms}ms", "limit", "100000"], ns=NS_ISP)
    set_bottleneck(cfg.link_dl_mbps, cfg.link_ul_mbps, cfg)
    os.makedirs("/run/pathqos", exist_ok=True)


def set_bottleneck(dl_mbps: float, ul_mbps: float, cfg: Config) -> None:
    """Change the emulated ISP line rate. Ground truth for the capacity estimator."""
    if not (0.5 <= dl_mbps <= 10_000 and 0.5 <= ul_mbps <= 10_000):
        raise ValueError("bottleneck rate out of range")
    buf = str(cfg.modem_buffer_bytes)
    run(["tc", "qdisc", "replace", "dev", ISP_RIF, "root", "tbf", "rate", f"{dl_mbps}mbit",
         "burst", "32kb", "limit", buf], ns=NS_ISP)
    run(["tc", "qdisc", "replace", "dev", ISP_SIF, "parent", "1:1", "handle", "10:", "tbf", "rate",
         f"{ul_mbps}mbit", "burst", "32kb", "limit", str(cfg.modem_buffer_bytes // 2)], ns=NS_ISP)
    _state.update(dl_mbps=dl_mbps, ul_mbps=ul_mbps)


def bottleneck() -> dict:
    if _state["dl_mbps"] is None and exists():
        try:
            q = json.loads(run(["tc", "-j", "qdisc", "show", "dev", ISP_RIF], ns=NS_ISP, quiet=True).stdout)
            for item in q:
                if item.get("kind") == "tbf":
                    _state["dl_mbps"] = round(item["options"]["rate"] * 8 / 1e6, 2)
        except Exception:
            pass
    return dict(_state)


def isp_backlog_bytes() -> int:
    q = json.loads(run(["tc", "-s", "-j", "qdisc", "show", "dev", ISP_RIF], ns=NS_ISP, quiet=True).stdout)
    return sum(int(item.get("backlog", 0)) for item in q if item.get("kind") == "tbf")


def describe() -> dict:
    return {
        "namespaces": list(NAMESPACES),
        "links": [{"a": f"{a}:{ai}", "b": f"{b}:{bi}"} for a, ai, b, bi in LINKS],
        "addresses": {f"{ns}:{dev}": a for (ns, dev), a in ADDRS.items()},
        "devices": {k: {"ipv4": v[0], "ipv6": v[1]} for k, v in DEVICES.items()},
        "server": {"ipv4": SERVER_V4, "ipv6": SERVER_V6},
        "bottleneck": bottleneck(),
        "emulated": True,
    }
