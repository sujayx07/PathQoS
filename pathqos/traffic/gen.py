"""Live traffic generators. Each role runs as its own process inside a testbed namespace.

Timestamps use CLOCK_REALTIME; all namespaces share one host kernel clock, so the
one-way delay computed as recv_ns - send_ns is exact (no NTP skew).
"""
from __future__ import annotations

import argparse
import csv
import random
import socket
import struct
import threading
import time

from .models import CallModel, GameModel

HDR = struct.Struct("!QQ")  # seq, send_ns


def _family(addr: str) -> int:
    return socket.AF_INET6 if ":" in addr else socket.AF_INET


def _pad(size: int, seq: int, t_ns: int) -> bytes:
    return HDR.pack(seq, t_ns) + b"\0" * max(0, size - HDR.size)


def _sleep_until(t_abs: float) -> None:
    while True:
        d = t_abs - time.perf_counter()
        if d <= 0:
            return
        time.sleep(d if d > 0.002 else 0)


class _Flusher:
    """Buffers rows and appends them to a CSV every 0.5 s so live readers can tail the file."""

    def __init__(self, path: str, header: list[str]):
        self.path, self.rows, self.lock = path, [], threading.Lock()
        with open(path, "w", newline="") as f:
            csv.writer(f).writerow(header)
        self.last = time.time()

    def add(self, row):
        with self.lock:
            self.rows.append(row)
        if time.time() - self.last > 0.5:
            self.flush()

    def flush(self):
        with self.lock:
            rows, self.rows = self.rows, []
        if rows:
            with open(self.path, "a", newline="") as f:
                csv.writer(f).writerows(rows)
        self.last = time.time()


def call_send(a):
    s = socket.socket(_family(a.dst), socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 4 << 20)
    s.bind((a.src, a.sport))
    t0 = time.perf_counter()
    t = t0
    for seq, (dt, size, _d) in enumerate(CallModel(a.seed, video_kbps=a.kbps).packets(a.duration)):
        t += dt
        _sleep_until(t)
        try:
            s.sendto(_pad(size, seq, time.time_ns()), (a.dst, a.port))
        except OSError:
            pass


def call_recv(a):
    s = socket.socket(_family(a.bind), socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 << 20)
    s.bind((a.bind, a.port))
    s.settimeout(0.5)
    out = _Flusher(a.log, ["seq", "send_ns", "recv_ns", "size"])
    end = time.time() + a.duration + 3
    while time.time() < end:
        try:
            data = s.recv(2048)
        except socket.timeout:
            out.flush()
            continue
        now = time.time_ns()
        if len(data) >= HDR.size:
            seq, sent = HDR.unpack_from(data)
            out.add((seq, sent, now, len(data)))
    out.flush()


def game_echo(a):
    s = socket.socket(_family(a.bind), socket.SOCK_DGRAM)
    s.bind((a.bind, a.port))
    s.settimeout(1.0)
    rng = random.Random(a.seed)
    end = time.time() + a.duration + 5
    while time.time() < end:
        try:
            data, peer = s.recvfrom(2048)
        except socket.timeout:
            continue
        s.sendto(data[:HDR.size] + b"\0" * rng.randint(120, 400), peer)


def game_client(a):
    s = socket.socket(_family(a.dst), socket.SOCK_DGRAM)
    s.bind((a.src, a.sport))
    s.settimeout(0.2)
    out = _Flusher(a.log, ["seq", "send_ns", "recv_ns", "size"])
    done = threading.Event()

    def rx():
        while not done.is_set():
            try:
                data = s.recv(2048)
            except socket.timeout:
                continue
            except OSError:
                return
            seq, sent = HDR.unpack_from(data)
            out.add((seq, sent, time.time_ns(), len(data)))

    th = threading.Thread(target=rx, daemon=True)
    th.start()
    t = time.perf_counter()
    seq = 0
    for dt, size, d in GameModel(a.seed).packets(a.duration):
        if d != "up":
            continue
        t += dt
        _sleep_until(t)
        try:
            s.sendto(_pad(size, seq, time.time_ns()), (a.dst, a.port))
        except OSError:
            pass
        seq += 1
    time.sleep(1.0)
    done.set()
    th.join(timeout=1)
    out.flush()


def stream_server(a):
    s = socket.socket(_family(a.bind), socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind((a.bind, a.port))
    s.listen(16)
    chunk = b"\0" * 65536

    def serve(c):
        f = c.makefile("rb")
        try:
            for line in f:
                n = int(line.strip() or 0)
                while n > 0:
                    k = min(n, len(chunk))
                    c.sendall(chunk[:k])
                    n -= k
        except (OSError, ValueError):
            pass
        finally:
            c.close()

    s.settimeout(1.0)
    end = time.time() + a.duration + 10
    while time.time() < end:
        try:
            c, _ = s.accept()
        except socket.timeout:
            continue
        threading.Thread(target=serve, args=(c,), daemon=True).start()


def stream_client(a):
    s = socket.socket(_family(a.dst), socket.SOCK_STREAM)
    s.bind((a.src, 0))
    s.connect((a.dst, a.port))
    s.settimeout(30)
    out = _Flusher(a.log, ["segment", "start_ns", "end_ns", "bytes"])
    rng = random.Random(a.seed)
    seg_bytes = int(a.mbps * 1e6 / 8 * a.segment)
    t_end = time.time() + a.duration
    seg = 0
    while time.time() < t_end:
        start = time.time()
        want = int(seg_bytes * rng.uniform(0.85, 1.15))
        s.sendall(f"{want}\n".encode())
        got = 0
        try:
            while got < want:
                b = s.recv(min(262144, want - got))
                if not b:
                    raise OSError("closed")
                got += len(b)
        except OSError:
            out.add((seg, int(start * 1e9), time.time_ns(), got))
            break
        out.add((seg, int(start * 1e9), time.time_ns(), got))
        seg += 1
        time.sleep(max(0.0, start + a.segment - time.time()))
    out.flush()
    s.close()


def main(argv=None):
    p = argparse.ArgumentParser(prog="pathqos.traffic.gen")
    sub = p.add_subparsers(dest="role", required=True)
    for name in ("call-send", "game-client", "stream-client"):
        q = sub.add_parser(name)
        q.add_argument("--src", required=True)
        q.add_argument("--sport", type=int, default=0)
        q.add_argument("--dst", required=True)
        q.add_argument("--port", type=int, required=True)
        q.add_argument("--seed", type=int, default=1)
        q.add_argument("--duration", type=float, default=30)
        q.add_argument("--kbps", type=float, default=2000)
        q.add_argument("--mbps", type=float, default=12)
        q.add_argument("--segment", type=float, default=2.0)
        q.add_argument("--log", default="/dev/null")
    for name in ("call-recv", "game-echo", "stream-server"):
        q = sub.add_parser(name)
        q.add_argument("--bind", required=True)
        q.add_argument("--port", type=int, required=True)
        q.add_argument("--seed", type=int, default=1)
        q.add_argument("--duration", type=float, default=30)
        q.add_argument("--log", default="/dev/null")
    a = p.parse_args(argv)
    {"call-send": call_send, "call-recv": call_recv, "game-echo": game_echo, "game-client": game_client,
     "stream-server": stream_server, "stream-client": stream_client}[a.role](a)


if __name__ == "__main__":
    main()
