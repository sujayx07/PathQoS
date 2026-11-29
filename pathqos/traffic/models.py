"""Seeded traffic models shared by the live generators and the synthetic classifier dataset.

Each model yields (delay_before_send_s, size_bytes, direction) where direction is
"down" (server -> home) or "up" (home -> server). Sizes are UDP/TCP payload sizes.
"""
from __future__ import annotations

import random
from dataclasses import dataclass

CALL_PORTS = list(range(3478, 3482)) + list(range(8801, 8811)) + list(range(19302, 19310))
GAME_PORTS = [3074, 3478, 9000] + list(range(27015, 27031))


@dataclass
class CallModel:
    """Video call: 50 pps audio + ~30 fps video frames split into MTU-sized packets."""
    seed: int
    video_kbps: float = 2000.0
    fps: float = 30.0

    def packets(self, duration_s: float):
        rng = random.Random(self.seed)
        t, next_audio, next_frame = 0.0, 0.0, 0.0
        mean_frame = self.video_kbps * 1000 / 8 / self.fps
        while t < duration_s:
            if next_audio <= next_frame:
                yield next_audio - t, rng.randint(90, 160), "down"
                t = next_audio
                next_audio += 0.020
            else:
                frame = max(400, int(rng.gauss(mean_frame, mean_frame * 0.35)))
                if rng.random() < 0.03:
                    frame *= 4
                first = True
                while frame > 0:
                    sz = min(1200, frame)
                    yield (next_frame - t) if first else 0.0002, sz, "down"
                    if first:
                        t = next_frame
                    first = False
                    frame -= sz
                next_frame += 1.0 / self.fps * rng.uniform(0.9, 1.1)


@dataclass
class GameModel:
    """Game client: small upstream inputs at ~60 pps, server state updates at ~30 pps."""
    seed: int
    up_pps: float = 60.0
    down_pps: float = 30.0

    def packets(self, duration_s: float):
        rng = random.Random(self.seed)
        t, nu, nd = 0.0, 0.0, 0.0
        while t < duration_s:
            if nu <= nd:
                yield nu - t, rng.randint(60, 140), "up"
                t = nu
                nu += rng.expovariate(self.up_pps) * 0.5 + 0.5 / self.up_pps
            else:
                yield nd - t, rng.randint(120, 420), "down"
                t = nd
                nd += 1.0 / self.down_pps * rng.uniform(0.85, 1.15)


@dataclass
class StreamModel:
    """Adaptive video: periodic segments fetched as fast as the path allows, idle in between."""
    seed: int
    bitrate_mbps: float = 12.0
    segment_s: float = 2.0
    link_mbps: float = 60.0

    def packets(self, duration_s: float):
        rng = random.Random(self.seed)
        t = 0.0
        seg_bytes = int(self.bitrate_mbps * 1e6 / 8 * self.segment_s)
        gap = 1448 * 8 / (self.link_mbps * 1e6)
        start = rng.uniform(0, 0.5)
        yield start, 300, "up"
        t = start
        while t < duration_s:
            seg_start = t
            yield 0.0, 300, "up"
            left = int(seg_bytes * rng.uniform(0.8, 1.2))
            while left > 0 and t < duration_s:
                sz = min(1448, left)
                yield gap, sz, "down"
                t += gap
                left -= sz
            wait = max(0.0, seg_start + self.segment_s - t)
            t += wait
            if wait > 0:
                yield wait, 52, "up"


@dataclass
class BulkModel:
    """Large download: back-to-back full-size segments with ACK-sized upstream packets."""
    seed: int
    link_mbps: float = 90.0

    def packets(self, duration_s: float):
        rng = random.Random(self.seed)
        t = 0.0
        gap = 1448 * 8 / (self.link_mbps * 1e6)
        n = 0
        while t < duration_s:
            yield gap * rng.uniform(0.7, 1.3), 1448, "down"
            t += gap
            n += 1
            if n % 2 == 0:
                yield 0.0, 52, "up"


def pick_port(rng: random.Random, well_known: list[int], p_known: float = 0.5) -> int:
    """Real calls and games often use ephemeral ports; only some use the well-known ranges."""
    if rng.random() < p_known:
        return rng.choice(well_known)
    return rng.randint(20000, 60999)
