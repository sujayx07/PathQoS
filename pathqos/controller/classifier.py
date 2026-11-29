"""C2 Classifier: deterministic rules baseline and a calibrated ML model, both on header metadata.

The ML model never executes commands or touches policy; it only returns (class, confidence).
"""
from __future__ import annotations

import json
import pickle
from pathlib import Path

import numpy as np

from ..config import ROOT
from ..traffic.models import CALL_PORTS, GAME_PORTS
from .features import FEATURES

MODEL_PATH = ROOT / "models" / "classifier.pkl"
META_PATH = ROOT / "models" / "classifier_meta.json"
LABELS = ["call", "gaming", "streaming", "bulk"]


def rules_classify(feat: np.ndarray, port: int) -> str:
    """Typical static rules: well-known ports for real-time UDP, rate thresholds for TCP."""
    f = dict(zip(FEATURES, feat))
    udp = f["proto_udp"] > 0.5
    if udp and port in CALL_PORTS:
        return "call"
    if udp and port in GAME_PORTS:
        return "gaming"
    if not udp and f["down_mbps"] > 8.0:
        return "bulk"
    if not udp and f["down_mbps"] > 0.3:
        return "streaming"
    return "unknown"


class MLClassifier:
    def __init__(self, path: Path = MODEL_PATH):
        self.model = None
        self.meta: dict = {}
        if path.exists():
            with open(path, "rb") as fh:
                self.model = pickle.load(fh)
            if META_PATH.exists():
                self.meta = json.loads(META_PATH.read_text())

    @property
    def available(self) -> bool:
        return self.model is not None

    def predict(self, feat: np.ndarray, tau: float) -> tuple[str, float]:
        proba = self.model.predict_proba(feat.reshape(1, -1))[0]
        i = int(np.argmax(proba))
        conf = float(proba[i])
        cls = list(self.model.classes_)[i]
        return (cls if conf >= tau else "unknown"), conf


class Classifier:
    """Chooses rules or ML per controller mode; user overrides always win."""

    def __init__(self, mode: str = "ml"):
        if mode not in ("ml", "rules"):
            raise ValueError("mode must be 'ml' or 'rules'")
        self.mode = mode
        self.ml = MLClassifier()
        if mode == "ml" and not self.ml.available:
            raise RuntimeError("ML classifier requested but models/classifier.pkl is missing; run `make train`")

    def classify(self, feat: np.ndarray, port: int, tau: float) -> tuple[str, float | None, str]:
        if self.mode == "ml":
            cls, conf = self.ml.predict(feat, tau)
            return cls, conf, "ml"
        return rules_classify(feat, port), None, "rules"

    def status(self) -> dict:
        return {"mode": self.mode, "ml_available": self.ml.available, "features": FEATURES,
                "labels": LABELS, "meta": self.ml.meta}
