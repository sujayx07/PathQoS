"""Generate a seeded synthetic flow dataset, train the ML classifier and compare it with the rules.

Usage: python -m pathqos.eval.train [--per-class 1500] [--seed 7]
Outputs: data/flows_synthetic.csv, models/classifier.pkl, models/classifier_meta.json,
         results/classifier_eval.json
"""
from __future__ import annotations

import argparse
import csv
import json
import pickle
import random
import time

import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import train_test_split

from ..config import RESULTS_DIR, ROOT, Config
from ..controller.classifier import LABELS, rules_classify
from ..controller.features import FEATURES, compute
from ..controller.observer import WELL_KNOWN
from ..traffic.models import CALL_PORTS, GAME_PORTS, BulkModel, CallModel, GameModel, StreamModel, pick_port


def synth_flow(label: str, rng: random.Random, window_s: float):
    seed = rng.randrange(1 << 30)
    v6 = rng.random() < 0.3
    # Each class includes hard variants that overlap with another class, as real traffic does.
    if label == "call":
        if rng.random() < 0.2:   # audio-only or very low video: resembles game traffic
            model = CallModel(seed, video_kbps=rng.uniform(40, 250), fps=rng.choice([5, 10, 15]))
        else:
            model = CallModel(seed, video_kbps=rng.uniform(600, 3500), fps=rng.choice([15, 24, 30]))
        proto, port = "udp", pick_port(rng, CALL_PORTS)
    elif label == "gaming":
        if rng.random() < 0.2:   # busy shooter: higher rate, larger updates, resembles a small call
            model = GameModel(seed, up_pps=rng.uniform(90, 160), down_pps=rng.uniform(50, 128))
        else:
            model = GameModel(seed, up_pps=rng.uniform(20, 128), down_pps=rng.uniform(10, 64))
        proto, port = "udp", pick_port(rng, GAME_PORTS)
    elif label == "streaming":
        br = rng.uniform(3, 25)
        if rng.random() < 0.3:   # link barely faster than the bitrate: near-continuous, resembles bulk
            link = rng.uniform(br * 1.05, br * 1.4)
        else:
            link = rng.uniform(br * 1.4, 95)
        model = StreamModel(seed, bitrate_mbps=br, segment_s=rng.uniform(1, 4), link_mbps=link)
        proto, port = "tcp", rng.choice([443, 443, 443, 80, rng.randint(1025, 60999)])
    else:
        if rng.random() < 0.25:  # app-limited download fetched in chunks: resembles streaming
            mb = rng.uniform(3, 30)
            model = StreamModel(seed, bitrate_mbps=mb * rng.uniform(0.7, 0.95), segment_s=rng.uniform(0.5, 2),
                                link_mbps=mb)
        else:
            model = BulkModel(seed, link_mbps=rng.uniform(3, 95))
        proto, port = "tcp", rng.choice([443, 443, 443, 80, rng.randint(1025, 60999)])
    hdr = (48 if v6 else 28) if proto == "udp" else (72 if v6 else 52)
    jitter = rng.uniform(0, 0.015)   # up to 15 ms of queueing jitter from competing traffic
    loss = rng.uniform(0, 0.03)
    t, times, sizes, dirs = 0.0, [], [], []
    for dt, size, d in model.packets(window_s):
        t += dt
        if t > window_s:
            break
        if rng.random() < loss:
            continue
        times.append(t + abs(rng.gauss(0, jitter)))
        sizes.append(size + hdr)
        dirs.append(1 if d == "down" else -1)
    order = np.argsort(times)
    times = [times[i] for i in order]
    sizes = [sizes[i] for i in order]
    dirs = [dirs[i] for i in order]
    feat = compute(times, sizes, dirs, proto == "udp", port in WELL_KNOWN, window_s)
    return feat, port


def ece(probs: np.ndarray, correct: np.ndarray, bins: int = 15) -> float:
    conf = probs.max(axis=1)
    edges = np.linspace(0, 1, bins + 1)
    total = 0.0
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            total += m.mean() * abs(correct[m].mean() - conf[m].mean())
    return float(total)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-class", type=int, default=1500)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args(argv)
    cfg = Config()
    rng = random.Random(a.seed)
    X, y, ports = [], [], []
    for label in LABELS:
        for _ in range(a.per_class):
            f, p = synth_flow(label, rng, cfg.classify_window_s)
            X.append(f)
            y.append(label)
            ports.append(p)
    X = np.array(X)
    y = np.array(y)
    ports = np.array(ports)

    (ROOT / "data").mkdir(exist_ok=True)
    with open(ROOT / "data" / "flows_synthetic.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(FEATURES + ["port", "label"])
        for row, p, lab in zip(X, ports, y):
            w.writerow([f"{v:.6g}" for v in row] + [int(p), lab])

    Xtr, Xte, ytr, yte, ptr, pte = train_test_split(X, y, ports, test_size=0.3, random_state=a.seed, stratify=y)
    base = RandomForestClassifier(n_estimators=200, max_depth=14, min_samples_leaf=2, random_state=a.seed, n_jobs=-1)
    model = CalibratedClassifierCV(base, method="isotonic", cv=3)
    t0 = time.time()
    model.fit(Xtr, ytr)
    train_s = time.time() - t0
    probs = model.predict_proba(Xte)
    classes = list(model.classes_)
    pred = np.array([classes[i] for i in probs.argmax(axis=1)])
    conf = probs.max(axis=1)
    abstain = conf < cfg.tau
    pred_gated = np.where(abstain, "unknown", pred)
    rules_pred = np.array([rules_classify(x, int(p)) for x, p in zip(Xte, pte)])

    t1 = time.perf_counter()
    for i in range(200):
        model.predict_proba(Xte[i:i + 1])
    infer_ms = (time.perf_counter() - t1) / 200 * 1000

    labels_all = LABELS + ["unknown"]

    def summary(p):
        pr, rc, f1, sup = precision_recall_fscore_support(yte, p, labels=LABELS, zero_division=0)
        return {
            "macro_f1": float(f1_score(yte, p, labels=LABELS, average="macro", zero_division=0)),
            "per_class": {c: {"precision": float(pr[i]), "recall": float(rc[i]), "f1": float(f1[i])}
                          for i, c in enumerate(LABELS)},
            "unknown_rate": float((p == "unknown").mean()),
            "confusion": {"labels": labels_all,
                          "matrix": confusion_matrix(yte, p, labels=labels_all).tolist()},
        }

    report = {
        "generated": time.strftime("%Y-%m-%d %H:%M:%S"),
        "dataset": {"source": "synthetic flows from pathqos.traffic.models (seeded)", "seed": a.seed,
                    "flows": int(len(y)), "per_class": a.per_class, "test_fraction": 0.3,
                    "window_s": cfg.classify_window_s, "file": "data/flows_synthetic.csv"},
        "model": {"type": "RandomForest(200 trees, depth 14) + isotonic calibration (3-fold)",
                  "train_seconds": round(train_s, 2), "inference_ms_per_flow": round(infer_ms, 3)},
        "tau": cfg.tau,
        "ml_raw": summary(pred),
        "ml_gated": summary(pred_gated),
        "ml_ece": ece(probs, (pred == yte).astype(float)),
        "rules": summary(rules_pred),
        "note": "Synthetic traffic only. Accuracy on real household traffic is not established.",
    }
    (ROOT / "models").mkdir(exist_ok=True)
    with open(ROOT / "models" / "classifier.pkl", "wb") as fh:
        pickle.dump(model, fh)
    meta = {k: report[k] for k in ("generated", "dataset", "model", "tau")}
    meta.update(macro_f1=report["ml_raw"]["macro_f1"], ece=report["ml_ece"])
    (ROOT / "models" / "classifier_meta.json").write_text(json.dumps(meta, indent=2))
    RESULTS_DIR.mkdir(exist_ok=True)
    (RESULTS_DIR / "classifier_eval.json").write_text(json.dumps(report, indent=2))
    print(f"ML macro-F1 {report['ml_raw']['macro_f1']:.3f} (gated {report['ml_gated']['macro_f1']:.3f}, "
          f"unknown {report['ml_gated']['unknown_rate']:.1%}), ECE {report['ml_ece']:.3f}; "
          f"rules macro-F1 {report['rules']['macro_f1']:.3f} (unknown {report['rules']['unknown_rate']:.1%})")


if __name__ == "__main__":
    main()
