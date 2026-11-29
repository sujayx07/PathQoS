"""The capture boundary: no payload byte may reach feature extraction."""
import socket
import struct

import numpy as np

from pathqos.controller import observer
from pathqos.controller.features import FEATURES, compute
from pathqos.controller.observer import SNAPLEN, Observer, parse_headers

SECRET = b"TOP-SECRET-TLS-RECORD-" * 40


def eth(etype):
    return b"\x02" * 6 + b"\x04" * 6 + struct.pack("!H", etype)


def ipv4_udp(payload, sport=40000, dport=3478):
    udp = struct.pack("!HHHH", sport, dport, 8 + len(payload), 0)
    total = 20 + len(udp) + len(payload)
    ip = struct.pack("!BBHHHBBH4s4s", 0x45, 0, total, 0, 0, 64, 17, 0,
                     socket.inet_aton("10.10.3.2"), socket.inet_aton("10.10.1.10"))
    return eth(0x0800) + ip + udp + payload


def ipv6_ext_tcp(payload):
    hop = bytes([60, 0]) + b"\x00" * 6          # hop-by-hop, next = destination options
    dst = bytes([6, 0]) + b"\x00" * 6           # destination options, next = TCP
    tcp = struct.pack("!HHIIBBHHH", 443, 51000, 1, 1, 0x50, 0x18, 65535, 0, 0)
    plen = len(hop) + len(dst) + len(tcp) + len(payload)
    ip6 = struct.pack("!IHBB16s16s", 6 << 28, plen, 0, 64, socket.inet_pton(socket.AF_INET6, "fd00:3::3"),
                      socket.inet_pton(socket.AF_INET6, "fd00:1::21"))
    return eth(0x86DD) + ip6 + hop + dst + tcp + payload


def test_snaplen_bounds_header_only():
    # Ethernet 14 + IPv6 40 + up to 4 x 8-byte extension headers + TCP 60 fits; payload does not matter.
    assert SNAPLEN <= 128


def test_ipv4_parse_returns_no_payload():
    frame = ipv4_udp(SECRET)
    h = parse_headers(frame[:SNAPLEN])
    assert h == {"family": 4, "proto": "udp", "src": "10.10.3.2", "dst": "10.10.1.10", "sport": 40000,
                 "dport": 3478, "length": 28 + len(SECRET)}
    assert not any(isinstance(v, (bytes, bytearray)) for v in h.values())


def test_ipv6_extension_headers_and_true_length():
    frame = ipv6_ext_tcp(SECRET)
    h = parse_headers(frame[:SNAPLEN])
    assert h["family"] == 6 and h["proto"] == "tcp" and h["sport"] == 443 and h["dport"] == 51000
    assert h["length"] == 40 + 16 + 20 + len(SECRET)


def test_payload_never_reaches_features():
    obs = Observer(window_s=1.0)
    for i in range(20):
        h = parse_headers(ipv4_udp(SECRET)[:SNAPLEN])
        obs.ingest(h, downstream=True, now=1000.0 + i * 0.02)
    f = obs.snapshot()[0]
    stored = [f.times, f.sizes, f.dirs]
    assert all(isinstance(x, (int, float)) for lst in stored for x in lst)
    vec = compute(f.times, f.sizes, f.dirs, True, True, 1.0)
    assert vec.shape == (len(FEATURES),) and np.isfinite(vec).all()
    blob = repr(f.__dict__).encode()
    assert SECRET[:10] not in blob


def test_truncated_frames_are_ignored():
    assert parse_headers(b"\x00" * 10) is None
    assert parse_headers(ipv4_udp(b"")[:30]) is None


def test_non_home_traffic_is_not_tracked():
    obs = Observer()
    h = {"family": 4, "proto": "udp", "src": "10.10.3.2", "dst": "10.10.2.1", "sport": 1, "dport": 2, "length": 100}
    obs.ingest(h, downstream=True, now=1.0)
    assert obs.snapshot() == []
