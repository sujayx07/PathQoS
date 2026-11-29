# 3-minute demo video: shot list

Record with OBS (or Win + G) at 1920×1080. Have two windows ready: a WSL terminal and the browser at
http://localhost:3000. Run `sudo ./demo.sh all` beforehand so the Experiments page has results.
Use the same numbers in the slides and the voice-over: read them from `results/summary.json`.

| Time | Screen | Action | Say (short) |
|---|---|---|---|
| 0:00–0:12 | Slide 1 | — | "PathQoS keeps a Linux shaper matched to a changing home link, honours temporary intent, and verifies every change. Everything here runs live on Linux." |
| 0:12–0:30 | Terminal | `sudo ./demo.sh check` then `sudo ./demo.sh serve` | "Four network namespaces: home, router, an emulated ISP with a deep modem buffer, and servers. All kernel modules present." |
| 0:30–0:45 | Dashboard · System | scroll the topology and module list | "The ISP link is emulated with TBF; PathQoS cannot see that queue, it infers it from delay." |
| 0:45–1:25 | Dashboard · Live console | choose **S2 WAN drop**, press **Run**; point at the capacity chart when the line falls to 20 Mbps | "A call and a download are running. The line drops to 20 Mbps. Delay spikes, the estimator backs off to the delivered rate, the shaper follows, and the call is back under the deadline within a few seconds." |
| 1:25–1:50 | Live console · Intent leases | request **work-call · laptop · 1 min**; show the countdown, the verification steps (Snapshot → Apply → Read back → Verify → Commit), the allocation bar | "Intent is a lease, not a permanent priority. It is admitted against a budget, verified, and when the minute is up the baseline comes back on its own." |
| 1:50–2:05 | Live console · Fault injection | **Bad rate** (while S2 or S1 is running) → verification shows **Roll back** | "We push a shaper rate three times the line. The verifier sees interactive delay rise beyond the A/A noise band and restores the snapshot." |
| 2:05–2:20 | Live console | **Kill controller** → banner "Controller offline" → back online in about 2 s; open Event log filtered on `watchdog` | "We kill the controller. A separate watchdog restores the known-safe configuration and restarts it." |
| 2:20–2:45 | Experiments page | S1/S2/S3 tables and the classifier table; open report.html briefly | "Five arms on the same seeds. Static CAKE is already good when the line is stable; the gain is when the line changes. ML vs rules is measured, not claimed." |
| 2:45–3:00 | Slide 10 | — | "Emulated parts are labelled, the Wi-Fi hop is future work, and everything reproduces with one command: sudo ./demo.sh all." |

Tips: keep the browser zoom at 90 % so the whole console fits; do one rehearsal take; if a live run
misbehaves, use the Experiments page's **Recorded experiment replay** (it is labelled as recorded).
