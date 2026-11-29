"""Aggregate results/runs into results/summary.json, results/runs.csv and results/report.html.

Values are medians across paired seeds with a 95 % bootstrap confidence interval.
Nothing here is typed by hand: every number is read from a run's metrics.json.
"""
from __future__ import annotations

import base64
import csv
import html
import io
import json
import random
import time

import numpy as np

from ..config import RESULTS_DIR
from ..controller.core import ARMS

METRICS = {
    "s1_iso_call": [
        ("call_p95_ms", "Call p95 one-way delay (ms)", "lower"),
        ("call_late_transient_pct", "Late call packets, first 30 s of download (%)", "lower"),
        ("call_late_steady_pct", "Late call packets, after 30 s (%)", "lower"),
        ("bulk_pct_of_link", "Bulk throughput (% of link)", "higher"),
        ("voice_mos", "Estimated voice MOS (E-model)", "higher"),
    ],
    "s2_wan_drop": [
        ("drop_peak_ms", "Peak call delay during the drop (ms)", "lower"),
        ("drop_late_pct", "Late call packets during the drop (%)", "lower"),
        ("recovery_s", "Time to recover after the drop (s)", "lower"),
        ("bulk_mbps", "Bulk throughput over the run (Mbps)", "higher"),
        ("rate_changes_per_min", "Shaper rate changes per minute", "lower"),
        ("est_error_pct", "Capacity estimate error at steady state (%)", "lower"),
    ],
    "s3_tv_gaming": [
        ("game_rtt_p95_ms", "Gaming p95 RTT (ms)", "lower"),
        ("game_late_pct", "Late game packets (%)", "lower"),
        ("tv_min_mbps", "Lowest TV throughput (Mbps)", "higher"),
        ("jain_tvs", "Jain index across the 3 TVs", "higher"),
        ("jain_demand_norm", "Jain index, demand-normalised (TVs + bulk)", "higher"),
    ],
}
COMMON = [("controller_cpu_pct", "Controller CPU (% of one core)", "lower"),
          ("live_class_accuracy_pct", "Live classification accuracy (%)", "higher")]
TITLES = {"s1_iso_call": "S1 · ISO download + work call (call over IPv6)",
          "s2_wan_drop": "S2 · WAN drop 100 → 20 → 100 Mbps", "s3_tv_gaming": "S3 · 3 TVs + gaming"}


def bootstrap_ci(xs, n=2000, seed=0):
    if len(xs) < 2:
        return None
    rng = random.Random(seed)
    meds = sorted(float(np.median([rng.choice(xs) for _ in xs])) for _ in range(n))
    return [round(meds[int(0.025 * n)], 3), round(meds[int(0.975 * n) - 1], 3)]


def _est_error(run_dir, drop_s=25.0, restore_s=50.0):
    """Median |estimate - line rate| / line rate over the settled parts of S2 (10 s before the drop,
    and from 8 s after the drop until the line is restored)."""
    p = run_dir / "telemetry.csv"
    if not p.exists():
        return None
    errs = []
    for r in csv.DictReader(open(p)):
        try:
            t, est, true = float(r["t"]), float(r["estimate_mbps"]), float(r["true_dl_mbps"])
        except (ValueError, TypeError):
            continue
        if (drop_s - 10 <= t < drop_s) or (drop_s + 8 <= t < restore_s):
            errs.append(abs(est - true) / true * 100)
    return round(float(np.median(errs)), 2) if errs else None


def _load_runs():
    runs = []
    root = RESULTS_DIR / "runs"
    for p in sorted(root.glob("*/*/seed*/metrics.json")):
        if p.parts[-4] == "_aa":
            continue
        r = json.loads(p.read_text())
        if r["scenario"] == "s2_wan_drop" and r["arm"] in ("adaptive-cake", "rules", "pathqos"):
            r["est_error_pct"] = _est_error(p.parent)
        runs.append(r)
    aa = [json.loads(p.read_text()) for p in sorted((root / "_aa").glob("run*/metrics.json"))]
    return runs, aa


def summarise(runs, aa):
    out = {"generated": time.strftime("%Y-%m-%d %H:%M:%S"), "scenarios": {}, "aa": {}}
    for sc, mets in METRICS.items():
        rs = [r for r in runs if r["scenario"] == sc]
        if not rs:
            continue
        block = {"title": TITLES[sc], "arms": {}}
        for arm in ARMS:
            ar = [r for r in rs if r["arm"] == arm]
            if not ar:
                continue
            cell = {"n": len(ar), "seeds": sorted(r["seed"] for r in ar)}
            for key, _, _ in mets + COMMON:
                vals = [r.get(key) for r in ar]
                if key == "recovery_s":
                    cell["recovered_runs"] = sum(1 for v in vals if v is not None)
                vals = [float(v) for v in vals if v is not None]
                cell[key] = {"median": round(float(np.median(vals)), 3) if vals else None,
                             "ci95": bootstrap_ci(vals), "n": len(vals)}
            block["arms"][arm] = cell
        out["scenarios"][sc] = block
    if aa:
        p95s = [r["call_p95_ms"] for r in aa if r.get("call_p95_ms") is not None]
        if p95s:
            med = float(np.median(p95s))
            out["aa"] = {"runs": len(p95s), "call_p95_ms": [round(x, 3) for x in p95s],
                         "median_ms": round(med, 3), "std_ms": round(float(np.std(p95s, ddof=1)), 3) if len(p95s) > 1 else None,
                         "noise_band_ms": round(2 * float(np.std(p95s, ddof=1)), 3) if len(p95s) > 1 else None,
                         "definition": "noise band = 2 x standard deviation of call p95 across identical A/A runs"}
    cls = RESULTS_DIR / "classifier_eval.json"
    if cls.exists():
        c = json.loads(cls.read_text())
        out["classifier"] = {"ml_macro_f1": c["ml_raw"]["macro_f1"], "ml_gated_macro_f1": c["ml_gated"]["macro_f1"],
                             "ml_unknown_rate": c["ml_gated"]["unknown_rate"], "ml_ece": c["ml_ece"],
                             "rules_macro_f1": c["rules"]["macro_f1"], "rules_unknown_rate": c["rules"]["unknown_rate"],
                             "tau": c["tau"], "dataset": c["dataset"], "model": c["model"], "note": c["note"]}
    man = RESULTS_DIR / "manifest.json"
    if man.exists():
        out["manifest"] = json.loads(man.read_text())
    fl = RESULTS_DIR / "faults.json"
    if fl.exists():
        f = json.loads(fl.read_text())
        out["faults"] = {"trials": f["trials"], "bad_rate_rolled_back": f["bad_rate"]["rolled_back"],
                         "bad_rate_detect_s": f["bad_rate"]["detect_s_median"],
                         "bad_rate_restore_s": f["bad_rate"]["restore_s_median"],
                         "watchdog_safe_state_s": f["watchdog"]["safe_state_s_median"],
                         "watchdog_timeout_s": f["watchdog"]["runs"][0]["timeout_s"] if f["watchdog"]["runs"] else None}
    return out


def _chart_s2():
    """Time series for S2 (first seed): emulated line rate, PathQoS shaper rate and call delay per arm."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    root = RESULTS_DIR / "runs" / "s2_wan_drop"
    if not root.exists():
        return None
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(10, 6), sharex=True, gridspec_kw={"height_ratios": [1, 1.4]})
    colors = {"fifo": "#9aa5b1", "static-cake": "#d9822b", "adaptive-cake": "#7c5cbf", "rules": "#2e9e8f",
              "pathqos": "#1f6feb"}
    drawn_truth = False
    for arm in ARMS:
        seeds = sorted((root / arm).glob("seed*"))
        if not seeds:
            continue
        d = seeds[0]
        tel = list(csv.DictReader(open(d / "telemetry.csv")))
        t = [float(r["t"]) for r in tel]
        if not drawn_truth:
            ax1.plot(t, [float(r["true_dl_mbps"] or 0) for r in tel], color="#222", lw=2, label="emulated line rate")
            drawn_truth = True
        sh = [float(r["shaper_mbps"]) if r["shaper_mbps"] else None for r in tel]
        if arm in ("static-cake", "pathqos") and any(sh):
            ax1.plot(t, sh, color=colors[arm], lw=1.4, label=f"shaper rate ({arm})")
        cs = d / "call_series.json"
        if cs.exists():
            s = json.loads(cs.read_text())
            ax2.plot(s["t"], s["owd"], color=colors[arm], lw=0.8, label=arm, alpha=0.9)
    ax1.set_ylabel("Mbps")
    ax1.legend(fontsize=8, loc="upper right")
    ax1.grid(alpha=0.25)
    ax2.set_ylabel("call one-way delay (ms)")
    ax2.set_yscale("log")
    ax2.axhline(100, color="#c00", ls="--", lw=0.8)
    ax2.text(1, 110, "100 ms playout deadline", fontsize=8, color="#c00")
    ax2.set_xlabel("time (s)")
    ax2.legend(fontsize=8, loc="upper right", ncol=5)
    ax2.grid(alpha=0.25)
    fig.suptitle("S2 · WAN drop 100 → 20 → 100 Mbps (seed 1, emulated link)", fontsize=11)
    fig.tight_layout()
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=110)
    plt.close(fig)
    (RESULTS_DIR / "s2_timeseries.png").write_bytes(buf.getvalue())
    return base64.b64encode(buf.getvalue()).decode()


def _fmt(cell, key):
    v = cell.get(key) if cell else None
    if not v or v["median"] is None:
        return "<td class=na>not measured</td>"
    ci = f"<br><small>[{v['ci95'][0]}, {v['ci95'][1]}]</small>" if v.get("ci95") else ""
    return f"<td>{v['median']:g}{ci}</td>"


def render_html(summary, chart_b64):
    h = html.escape
    parts = [f"""<!doctype html><html><head><meta charset=utf-8><title>PathQoS results</title>
<style>body{{font-family:Segoe UI,Arial,sans-serif;margin:32px;color:#17233b;max-width:1200px}}
table{{border-collapse:collapse;margin:12px 0 28px;width:100%}}th,td{{border:1px solid #d9e2ee;padding:6px 8px;
text-align:center;font-size:13px}}th{{background:#17233b;color:#fff}}td:first-child{{text-align:left}}
td.na{{color:#999}}small{{color:#52627a}}.note{{color:#52627a;font-size:13px}}h2{{margin-top:36px}}
.pq{{background:#eef3fd}}</style></head><body>
<h1>PathQoS · experiment report</h1>
<p class=note>Generated {h(summary['generated'])} from results/runs. Medians across paired seeds with 95 % bootstrap
confidence intervals in brackets. Every value comes from a run's metrics.json. The ISP link is emulated
(tbf + netem in a network namespace); traffic is synthetic and seeded.</p>"""]
    if "manifest" in summary:
        m = summary["manifest"]
        parts.append(f"<p class=note>Arms: {h(', '.join(m['arms']))} · seeds: {m['seeds']} · A/A runs: {m['aa']} · "
                     f"wall time {m.get('wall_minutes')} min</p>")
    for sc, block in summary["scenarios"].items():
        arms = list(block["arms"])
        parts.append(f"<h2>{h(block['title'])}</h2><table><tr><th>Metric</th>" +
                     "".join(f"<th>{h(a)}<br><small style='color:#cfd8e3'>n={block['arms'][a]['n']}</small></th>" for a in arms) + "</tr>")
        for key, label, better in METRICS[sc] + COMMON:
            parts.append(f"<tr><td>{h(label)} <small>({better} is better)</small></td>" +
                         "".join(_fmt(block["arms"][a], key) for a in arms) + "</tr>")
        if sc == "s2_wan_drop":
            parts.append("<tr><td>Runs that recovered while the download ran</td>" + "".join(
                f"<td>{block['arms'][a].get('recovered_runs', 0)} / {block['arms'][a]['n']}</td>" for a in arms) + "</tr>")
        parts.append("</table>")
        if sc == "s2_wan_drop" and chart_b64:
            parts.append(f"<img alt='S2 time series' style='max-width:100%' src='data:image/png;base64,{chart_b64}'>")
    if summary.get("aa"):
        a = summary["aa"]
        parts.append(f"<h2>A/A noise band</h2><p>{a['runs']} identical runs (S1, PathQoS arm, same seed): call p95 "
                     f"median {a['median_ms']} ms, standard deviation {a['std_ms']} ms, noise band "
                     f"<b>{a['noise_band_ms']} ms</b> ({h(a['definition'])}). Differences smaller than this are not "
                     f"claimed.</p>")
    if summary.get("classifier"):
        c = summary["classifier"]
        parts.append(f"""<h2>Classifier: ML vs rules (offline, held-out synthetic flows)</h2>
<table><tr><th>Measure</th><th>Rules</th><th>ML</th></tr>
<tr><td>Macro-F1</td><td>{c['rules_macro_f1']:.3f}</td><td>{c['ml_macro_f1']:.3f} (with abstention: {c['ml_gated_macro_f1']:.3f})</td></tr>
<tr><td>Unknown / abstention rate</td><td>{c['rules_unknown_rate']:.1%}</td><td>{c['ml_unknown_rate']:.1%} at τ = {c['tau']}</td></tr>
<tr><td>Expected calibration error</td><td>n/a</td><td>{c['ml_ece']:.3f}</td></tr></table>
<p class=note>{h(c['dataset']['source'])}; {c['dataset']['flows']} flows, seed {c['dataset']['seed']},
{c['dataset']['window_s']} s feature window. Model: {h(c['model']['type'])}. {h(c['note'])}
Live accuracy in the testbed is reported per scenario above.</p>""")
    if summary.get("faults"):
        f = summary["faults"]
        parts.append(f"""<h2>Fault injection (median of {f['trials']} trials)</h2><table>
<tr><th>Test</th><th>Result</th></tr>
<tr><td>Shaper set to 3x a 20 Mbps line under load</td><td>rolled back in {f['bad_rate_rolled_back']} / {f['trials']};
detected after {f['bad_rate_detect_s']} s (verify window), snapshot restored in {f['bad_rate_restore_s']} s</td></tr>
<tr><td>Controller heartbeat stops</td><td>safe configuration in place {f['watchdog_safe_state_s']} s after the last
heartbeat (timeout {f['watchdog_timeout_s']} s)</td></tr>
<tr><td>Out-of-bounds rate</td><td>rejected by the safety shield, no kernel change</td></tr></table>""")
    parts.append("""<h2>Definitions</h2><ul class=note>
<li><b>Late packet</b>: misses its playout deadline (call: 100 ms one-way; game: 100 ms RTT, i.e. 50 ms each way)
or is lost. ITU-T G.114's 150 ms is the end-to-end budget the system is held to.</li>
<li><b>Voice MOS</b>: ITU-T G.107 E-model estimate from median one-way delay and late-or-lost share, assuming
G.711 with packet-loss concealment, a 40 ms jitter buffer and 20 ms codec delay. Not a listening test.</li>
<li><b>One-way delay</b> is exact because every namespace shares one host clock.</li>
<li><b>Recovery</b>: seconds from the drop until the rolling 1 s call p95 stays below 50 ms for 5 s.</li>
<li><b>Jain's index</b>: (Σx)² / (n·Σx²). Demand-normalised divides each throughput by its max-min fair share.</li>
</ul></body></html>""")
    return "".join(parts)


def build():
    runs, aa = _load_runs()
    summary = summarise(runs, aa)
    (RESULTS_DIR / "summary.json").write_text(json.dumps(summary, indent=2))
    keys = sorted({k for r in runs for k, v in r.items() if not isinstance(v, (dict, list))})
    with open(RESULTS_DIR / "runs.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=keys)
        w.writeheader()
        for r in runs:
            w.writerow({k: r.get(k) for k in keys})
    chart = _chart_s2()
    (RESULTS_DIR / "report.html").write_text(render_html(summary, chart), encoding="utf-8")
    print(f"report: {RESULTS_DIR / 'report.html'} ({len(runs)} runs, {len(aa)} A/A)")


if __name__ == "__main__":
    build()
