"""C1 Flow Observer: header-only packet capture on the router's LAN interface.

Privacy boundary: each recv() reads at most SNAPLEN bytes, which covers Ethernet +
IPv6 with extension headers + TCP/UDP headers. The parser extracts header fields
only, packet length comes from the IP header, and no payload byte is ever returned.
"""
from __future__ import annotations

import os
import socket
import struct
import threading
import time
from dataclasses import dataclass, field

from ..config import DEVICES, LAN_IF, NS_ROUTER, PROBE_PORT
from ..traffic.models import CALL_PORTS, GAME_PORTS

SNAPLEN = 128
ETH_P_ALL = 0x0003
PACKET_OUTGOING = 4
IPV6_EXT = {0, 43, 44, 60, 51}
HOME_PREFIXES = ("10.10.1.", "fd00:1:")
WELL_KNOWN = set(CALL_PORTS) | set(GAME_PORTS) | {443, 80}
SYSTEM_PORTS = {PROBE_PORT, 5201}
_IP_TO_DEVICE = {ip: name for name, pair in DEVICES.items() for ip in pair}


def parse_headers(frame: bytes) -> dict | None:
    """Return header fields from an Ethernet frame, or None. Never returns payload bytes."""
    if len(frame) < 14:
        return None
    etype = struct.unpack_from("!H", frame, 12)[0]
    off = 14
    if etype == 0x8100 and len(frame) >= 18:
        etype = struct.unpack_from("!H", frame, 16)[0]
        off = 18
    if etype == 0x0800:
        if len(frame) < off + 20:
            return None
        vihl = frame[off]
        ihl = (vihl & 0x0F) * 4
        total = struct.unpack_from("!H", frame, off + 2)[0]
        proto = frame[off + 9]
        src = socket.inet_ntop(socket.AF_INET, frame[off + 12:off + 16])
        dst = socket.inet_ntop(socket.AF_INET, frame[off + 16:off + 20])
        l4 = off + ihl
        fam = 4
    elif etype == 0x86DD:
        if len(frame) < off + 40:
            return None
        total = struct.unpack_from("!H", frame, off + 4)[0] + 40
        proto = frame[off + 6]
        src = socket.inet_ntop(socket.AF_INET6, frame[off + 8:off + 24])
        dst = socket.inet_ntop(socket.AF_INET6, frame[off + 24:off + 40])
        l4 = off + 40
        hops = 0
        while proto in IPV6_EXT and hops < 6 and len(frame) >= l4 + 8:
            nxt = frame[l4]
            ln = (frame[l4 + 1] + 2) * 4 if proto == 51 else (8 if proto == 44 else (frame[l4 + 1] + 1) * 8)
            proto, l4, hops = nxt, l4 + ln, hops + 1
        fam = 6
    else:
        return None
    if proto not in (6, 17) or len(frame) < l4 + 4:
        return None
    sport, dport = struct.unpack_from("!HH", frame, l4)
    return {"family": fam, "proto": "udp" if proto == 17 else "tcp", "src": src, "dst": dst,
            "sport": sport, "dport": dport, "length": total}


def is_home(ip: str) -> bool:
    return ip.startswith(HOME_PREFIXES)


@dataclass
class Flow:
    key: tuple
    first: float
    last: float = 0.0
    bytes_down: int = 0
    bytes_up: int = 0
    pkts: int = 0
    times: list = field(default_factory=list)
    sizes: list = field(default_factory=list)
    dirs: list = field(default_factory=list)
    cls: str = "unknown"            # effective class (after overrides and intent pins)
    conf: float | None = None
    source: str = "pending"
    base_cls: str = "unknown"       # what the classifier itself decided
    base_conf: float | None = None
    base_src: str = "pending"
    applied_mark: int | None = None
    override: str | None = None
    history: list = field(default_factory=list)
    rate_down_mbps: float = 0.0
    rate_up_mbps: float = 0.0
    _prev: tuple = (0.0, 0, 0)
    label: str | None = None

    @property
    def id(self) -> str:
        p, h, hp, r, rp = self.key
        return f"{p}-{h}-{hp}-{r}-{rp}".replace(":", "_")

    def as_dict(self) -> dict:
        p, h, hp, r, rp = self.key
        return {
            "id": self.id, "proto": p, "home_ip": h, "home_port": hp, "remote_ip": r, "remote_port": rp,
            "family": "IPv6" if ":" in h else "IPv4", "device": _IP_TO_DEVICE.get(h, h),
            "class": self.cls, "confidence": self.conf, "source": self.source, "override": self.override,
            "classifier_class": self.base_cls, "classifier_confidence": self.base_conf,
            "rate_down_mbps": round(self.rate_down_mbps, 3), "rate_up_mbps": round(self.rate_up_mbps, 3),
            "bytes": self.bytes_down + self.bytes_up, "packets": self.pkts,
            "first_seen": self.first, "last_seen": self.last, "history": self.history[-10:],
            "system": rp in SYSTEM_PORTS or hp in SYSTEM_PORTS,
        }


class Observer:
    def __init__(self, window_s: float = 2.0, max_samples: int = 60000):
        self.window_s = window_s
        self.max_samples = max_samples
        self.flows: dict[tuple, Flow] = {}
        self.lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.packets_seen = 0

    def start(self, netns: str = NS_ROUTER, ifname: str = LAN_IF) -> None:
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, args=(netns, ifname), daemon=True, name="observer")
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)

    def _run(self, netns: str, ifname: str) -> None:
        fd = os.open(f"/run/netns/{netns}", os.O_RDONLY)
        os.setns(fd, os.CLONE_NEWNET)  # affects this thread only
        os.close(fd)
        s = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(ETH_P_ALL))
        s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 8 << 20)
        s.bind((ifname, 0))
        s.settimeout(0.5)
        while not self._stop.is_set():
            try:
                frame, addr = s.recvfrom(SNAPLEN)
            except socket.timeout:
                continue
            except OSError:
                break
            h = parse_headers(frame)
            if h:
                self.ingest(h, addr[2] == PACKET_OUTGOING, time.time())
        s.close()

    def ingest(self, h: dict, downstream: bool, now: float) -> None:
        if downstream:
            if not is_home(h["dst"]):
                return
            key = (h["proto"], h["dst"], h["dport"], h["src"], h["sport"])
        else:
            if not is_home(h["src"]):
                return
            key = (h["proto"], h["src"], h["sport"], h["dst"], h["dport"])
        self.packets_seen += 1
        with self.lock:
            f = self.flows.get(key)
            if f is None:
                f = self.flows[key] = Flow(key=key, first=now)
                f._prev = (now, 0, 0)
            f.last = now
            f.pkts += 1
            if downstream:
                f.bytes_down += h["length"]
            else:
                f.bytes_up += h["length"]
            if now - f.first <= self.window_s + 0.25 and len(f.times) < self.max_samples:
                f.times.append(now)
                f.sizes.append(h["length"])
                f.dirs.append(1 if downstream else -1)

    def tick(self, now: float, idle_expire_s: float = 10.0) -> None:
        with self.lock:
            for k in list(self.flows):
                f = self.flows[k]
                t0, bd, bu = f._prev
                dt = now - t0
                if dt >= 0.5:
                    f.rate_down_mbps = (f.bytes_down - bd) * 8 / dt / 1e6
                    f.rate_up_mbps = (f.bytes_up - bu) * 8 / dt / 1e6
                    f._prev = (now, f.bytes_down, f.bytes_up)
                if now - f.last > idle_expire_s:
                    del self.flows[k]

    def snapshot(self) -> list[Flow]:
        with self.lock:
            return list(self.flows.values())

    def get(self, flow_id: str) -> Flow | None:
        with self.lock:
            for f in self.flows.values():
                if f.id == flow_id:
                    return f
        return None

    def window_ready(self, f: Flow, now: float) -> bool:
        return now - f.first >= self.window_s and len(f.times) >= 8

    @staticmethod
    def port_of_interest(f: Flow) -> int:
        _, _, hp, _, rp = f.key
        return rp if rp in WELL_KNOWN or rp < 1024 else hp
