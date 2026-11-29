# PathQoS — Round 2 Deck (Case Study 3)

## Rules for this deck (read before filling it in)

1. **Every `{{…}}` value comes from your own run** (`results/summary.json` produced by `./demo.sh`). Never type one by hand, never copy one from another project's README, never round in your favour.
2. **If a result is worse than hoped, print it anyway.** "ML classifier did not beat rules on scenario X" is still a valid, credible answer to the brief's AI requirement. Fabrication is the only thing that guarantees rejection.
3. **Values marked "design parameter"** are settings you chose. Present them as settings, not results.
4. **The deck and the 3-minute video show the same three headline numbers.**
5. **Delete anything you didn't build.** If a feature isn't running in the video, it goes in "Future work" on Slide 10 or gets cut.

---

## Slide 1 — Title

**Title:** PathQoS — An Intent-Aware, Self-Verifying QoS Controller for Home Broadband
**Subtitle:** Tata Elxsi TELIPORT S4 · Case Study 3 · Team {{TEAM_NAME}}
**One-line thesis:** *A shaper is only as good as its rate setting. PathQoS keeps the rate correct as the link changes, honours temporary user intent without starving anyone, and checks every policy change before committing it.*

**Three headline results (measured on Linux, median of {{N_RUNS}} paired-seed runs):**

| | Static CAKE | PathQoS |
|---|---|---|
| Call p95 one-way delay after 100→20 Mbps drop | {{S2_CAKE_P95}} ms | **{{S2_PQ_P95}} ms** |
| Time to re-converge after the drop | {{S2_CAKE_T}} s / never | **{{S2_PQ_T}} s** |
| Bulk download throughput retained during a work call | {{S1_CAKE_BULK}} % | **{{S1_PQ_BULK}} %** |

**Footer:** Built and demonstrated on Linux {{DISTRO_VERSION}}, kernel {{KERNEL}} · no payload inspection · repo: {{REPO_URL}}

**Speaker notes:** "Good morning. Linux already has excellent queue management in CAKE, but it only works if you tell it the right link speed, and home links change. PathQoS measures the link continuously, re-tunes CAKE, lets a user say 'protect my work call for 45 minutes', and verifies every change before committing it. Everything you'll see is measured on our Linux testbed and reproducible with one command."

---

## Slide 2 — The Problem, and What Already Exists

**Claim:** CAKE and FQ-CoDel solve steady-state bufferbloat. Three gaps remain: the rate has to be set by hand, there's no way to express user intent, and nothing checks whether a change actually helped.

**Visual:** One latency-over-time chart from your testbed: call delay under static CAKE during a 100→20 Mbps drop. The latency jumps because the queue moves into the "modem", where CAKE can't manage it.

**What exists (factual, sourced):**

| Approach | What it does well | What it leaves open |
|---|---|---|
| FIFO / `pfifo_fast` (default) | Zero overhead | Bufferbloat under load |
| CAKE / FQ-CoDel (OpenWrt SQM) | Flow isolation, AQM, diffserv tins | Rate set manually; a stale rate pushes the queue upstream |
| `cake-autorate` (OpenWrt community) | Delay-based rate adaptation | No user intent, no classification, no verify/rollback loop |
| Consumer "device priority" features | Easy UX | Typically no published fairness or verification behaviour |

**Our contribution:** an adaptive rate controller, temporary intent leases with anti-starvation floors, and a snapshot → apply → verify → rollback loop, all checked on the same seeds against a deterministic baseline.

**Citations on slide:** Nichols & Jacobson, *Controlling Queue Delay*, ACM Queue 2012 · Høiland-Jørgensen et al., *Piece of CAKE*, IEEE LANMAN 2018 · RFC 8290 (FQ-CoDel)

**Speaker notes:** "We build on CAKE, we don't replace it. Our contribution is the controller around it: keep the rate right, add intent, verify every change."

---

## Slide 3 — Architecture (6 components, independently testable)

**Visual:** Layered diagram as the brief asks: **Device → Edge (router namespace) → Network (emulated ISP bottleneck) → Data → Analytics → UI.** Show the data plane (kernel) and control plane (user space) as two separate bands.

| # | Component | Input → Output | Failure handling |
|---|---|---|---|
| C1 | **Flow Observer** | conntrack + packet headers → per-flow features (sizes, inter-arrival times, rate, ports, DSCP) | Missing samples → flow stays "unknown" |
| C2 | **Classifier** | features → {class, confidence} | confidence < τ → "unknown" → Best-Effort tin; user override always wins |
| C3 | **Capacity Estimator** | delay probes + throughput → estimated bottleneck rate | No probe replies → hold last rate, decay toward safe floor |
| C4 | **Policy Engine + Intent Service** | classes, rate, active leases → candidate policy | Invalid policy rejected by bounds check |
| C5 | **Enforcer + Verifier** | candidate → `tc`/`nft` changes, read-back, QoE check → commit or rollback | Verify fails → restore snapshot |
| C6 | **Watchdog** (separate process) | controller heartbeat → safe-state restore | Heartbeat missed {{WD_TIMEOUT}} s → known-safe CAKE config |

**Data:** append-only SQLite event log (every decision, its inputs and its outcome). **UI:** dashboard + REST intent API.

**Stack (exact versions in setup guide):** Linux {{KERNEL}}, iproute2 {{IPROUTE2}}, nftables {{NFT}}, Python {{PY}}, scikit-learn {{SKL}}, iperf3 {{IPERF}}, irtt {{IRTT}}, Next.js dashboard.

**Speaker notes:** "Six components, each with a unit test suite and a defined failure mode. The kernel does the fast path; our Python controller runs at about a {{CTRL_INTERVAL}}-ms cadence and never touches packets directly."

---

## Slide 4 — Observe: Privacy-Safe Classification (and does the AI help?)

**Claim:** We classify traffic into broad classes from metadata only, expose confidence, and let users correct mistakes. We compare the ML classifier against a rule-based baseline.

**Classes:** Interactive-Call · Gaming · Streaming · Bulk · Unknown
**Features (no payload, works the same for IPv4 and IPv6):** packet-size statistics, inter-arrival-time variance, up/down byte ratio, flow rate, protocol, port range, DSCP. TLS/QUIC payloads are never read.
**Privacy check:** capture uses header-only snaplen ({{SNAPLEN}} bytes); a test asserts no payload bytes reach the feature extractor.

**Visual:** confusion matrix (ML) next to the rules baseline.

| Classifier | Macro-F1 | Calibration error (ECE) | Downstream: call p95 in S1 |
|---|---|---|---|
| Rules (ports + rate thresholds) | {{RULES_F1}} | n/a | {{RULES_S1_P95}} ms |
| ML ({{MODEL_TYPE}}) | {{ML_F1}} | {{ML_ECE}} | {{ML_S1_P95}} ms |

**Confidence & correction:** confidence < {{TAU}} (design parameter) → "Unknown" (safe default). `PUT /flows/{id}/class` lets a user pin a device or flow to a class, and the override is recorded in the event log.

**Honest scope:** labels come from our own traffic generators (synthetic, openly reproducible). Accuracy on real household traffic is not established.

**Speaker notes:** "The brief asks whether AI improves a measurable outcome. Here's the answer: F1 and, more importantly, the call latency it leads to, measured against a rules-only baseline on the same seeds." *(If the ML doesn't win, say: "On our data the ML gain was small, so rules remain the default and ML runs only for low-confidence flows.")*

---

## Slide 5 — Estimate: Link Capacity

**Claim:** When the WAN slows down, a static shaper keeps sending at the old rate and the queue builds in the modem, outside our control. PathQoS detects the delay rise and lowers the shaper rate.

**Method (delay-based, inspired by `cake-autorate`):**
- Probe one-way delay every {{PROBE_MS}} ms (design parameter) to the far end of the bottleneck.
- If delay exceeds baseline + {{DELAY_THRESH}} ms for {{K}} consecutive samples → multiply rate by {{DEC_FACTOR}}.
- If load is high and delay stays low → raise rate by {{INC_STEP}}.
- Shaper rate = {{SHAPE_PCT}} % of estimate. Rate is bounded to [{{MIN_RATE}}, {{MAX_RATE}}] Mbps.
- Link-layer overhead uses CAKE's built-in keyword (testbed: `ethernet`; cable: `docsis`. Values per `man tc-cake`).

**Visual:** time series of true bottleneck rate (netem/tbf ground truth) vs estimated rate vs call delay, through 100 → 20 → 100 Mbps.

**Measured:**

| Metric | Value |
|---|---|
| Estimation error at steady state (median) | {{EST_ERR}} % |
| Time from drop to call delay back under {{TARGET_MS}} ms | {{S2_PQ_T}} s |
| Peak call delay during transition | {{S2_PQ_PEAK}} ms (static CAKE: {{S2_CAKE_PEAK}} ms) |
| Rate changes per minute at steady state (stability) | {{FLAPS}} |

**Speaker notes:** "We confirm over several samples before acting, so adaptation takes {{S2_PQ_T}} seconds, not milliseconds. That's deliberate: it's the price of not flapping."

---

## Slide 6 — Decide: Intent Leases with Fairness Guarantees

**Claim:** A user's request is a bounded, expiring lease, not a permanent priority.

**API:** `POST /intents {device, goal: "work-call", ttl_min: 45}` → lease id, expiry, reserved rate, or a rejection with the reason.

**State machine:** Requested → Validated (admission check) → Active (TTL countdown) → Expired / Revoked → baseline policy restored.

**Bounds (design parameters):**
- Total reserved priority ≤ {{MAX_RESERVED_PCT}} % of estimated capacity. A request beyond that is rejected or downgraded, with an explanation.
- Max TTL {{MAX_TTL}} min, max {{MAX_LEASES}} concurrent leases.
- **Anti-starvation floor:** the bulk class always keeps ≥ {{BULK_FLOOR}} % of capacity (enforced through CAKE diffserv4 tin thresholds / HTB `rate`, per `man tc-cake`).

**Fairness metric:** Jain's index computed on **demand-normalised throughput** (each class's throughput ÷ its max-min fair share), so a 3 Mbps call and a 90 Mbps download can both score as "fair". Raw Jain's index is also reported.

**Measured (S3: 3 TVs + gaming):** min TV throughput {{S3_MIN_TV}} Mbps · gaming p95 RTT {{S3_GAME_P95}} ms · normalised Jain {{S3_JAIN}} · bulk never below floor: {{S3_FLOOR_OK}}

**Speaker notes:** "Intent buys protection, not starvation. When the lease ends, the previous policy comes back automatically. The video shows it."

---

## Slide 7 — Enforce & Verify: Closed Loop with Rollback

**Claim:** Every policy change is a hypothesis: applied, checked, then committed or rolled back.

**Visual:** Snapshot → Apply → Read-back → Verify → Commit / Rollback, with the real commands:

```
tc -j qdisc show dev eth-wan          # snapshot (JSON, hashed)
tc qdisc replace dev eth-wan root cake bandwidth 18Mbit diffserv4 ethernet
tc -j qdisc show dev eth-wan          # read-back: matches intended?
# verify: call p95 over a {{VERIFY_WIN}} s window vs pre-change ± noise band
```

**Rules:**
- Rollback triggers only if the verify-window p95 is worse than the pre-change value by more than the A/A noise band ({{NOISE_BAND}} ms). A single noisy sample can't trigger it.
- Each `tc qdisc replace` is a single netlink operation. Multi-step changes are rolled back as a unit from the snapshot.
- Independent watchdog: if the controller stops heartbeating, it restores the known-safe config (static CAKE at {{SAFE_RATE}} Mbps).
- IPv4 and IPv6 are classified and shaped identically (nftables `inet` family); S1 runs a dual-stack call.

**Measured (fault-injection test):** bad policy injected → detected in {{DETECT_S}} s → restored in {{RESTORE_S}} s. Controller killed → watchdog restored safe state in {{WD_S}} s.

**Speaker notes:** "We deliberately inject a bad policy and kill the controller in our test suite. Both times the system returns to a known-safe state. That's the 'bounded, observable, reversible' requirement, demonstrated."

---

## Slide 8 — Results: 3 Scenarios × 4 Arms

**Setup:** Linux network namespaces (client / router / ISP / server). The ISP namespace emulates the bottleneck with `tbf` + `netem` and a deliberately large buffer (labelled as emulation). {{N_RUNS}} paired-seed runs per cell; A/A runs set the noise band. Values: median [95 % CI].

**Arms:** Unmanaged FIFO · Static CAKE (95 Mbps) · Rules-only adaptive · PathQoS (ML + adaptive + intent)

| Scenario / metric | FIFO | Static CAKE | Rules | PathQoS |
|---|---|---|---|---|
| **S1 ISO + call:** call p95 delay (ms) | | | | |
| S1: late packets (> {{LATE_MS}} ms or lost) % | | | | |
| S1: call quality (E-model R → MOS, ITU-T G.107, estimate) | | | | |
| S1: bulk throughput retained % | | | | |
| **S2 100→20 Mbps:** peak call delay (ms) | | | | |
| S2: re-convergence time (s) | | | | |
| **S3 3 TVs + gaming:** gaming p95 RTT (ms) | | | | |
| S3: min TV throughput (Mbps) / normalised Jain | | | | |
| Controller CPU (% of one core) | — | — | | |

**Definitions under the table:** late packet = one-way delay > {{LATE_MS}} ms (ITU-T G.114 guidance) or lost · MOS is an E-model estimate from delay, loss and an assumed codec, not a subjective test · Jain per Jain, Chiu & Hawe 1984.

**Speaker notes:** "Read across a row. Static CAKE is excellent in S1 and S3. Our gain is concentrated in S2, the changing-link case, and we report it with confidence intervals against a measured noise floor."

*(Expect static CAKE to do well in S1. Say so; it builds credibility.)*

---

## Slide 9 — Reproducibility, Overhead, Compliance

**One command:** `sudo ./demo.sh all` → reset namespaces → apply impairment → run 4 arms × 3 scenarios → collect → `results/report.html` + raw CSV.

| Item | Evidence |
|---|---|
| Impairment settings | `scenarios/*.yaml` (rates, delays, buffer sizes, seeds) committed |
| Generated data | Traffic seeds + labelled flow dataset committed / regenerable |
| Exact versions | `SETUP.md` + `versions.lock` |
| Verification | `make test` (unit tests per component) + `./demo.sh verify` |
| CPU overhead | `pidstat` on controller: {{CPU_PCT}} % of one core at {{CTRL_INTERVAL}} ms cadence |
| Secrets | none committed; `.env.example` uses fictitious values; API bound to localhost by default |
| Licenses | `THIRD_PARTY_LICENSES.md`: kernel CAKE/netem (GPL-2.0), iproute2 (GPL-2.0), iperf3 (BSD-3), irtt (GPL-2.0), scikit-learn (BSD-3), Next.js (MIT); nothing redistributed |
| Root needed? | Yes, for `tc`/`nft` inside isolated namespaces (CAP_NET_ADMIN); no changes to the host's real interfaces |

**Visual:** screenshot of the terminal running `demo.sh` + screenshot of `report.html`.

---

## Slide 10 — Prototype Boundary, Limitations, Roadmap

**Built and demonstrated on Linux (this submission):** classifier with confidence + override · delay-based capacity estimator · intent lease API · CAKE/nftables enforcement (IPv4 + IPv6) · verify/rollback + watchdog · dashboard · one-command experiments.

**Emulated (labelled):** ISP bottleneck and modem buffer (`tbf`/`netem` in a namespace) · traffic is synthetic (call = constant-bitrate UDP that does not adapt its bitrate like real WebRTC).

**Known limitations — what production would need:**
1. **Wi-Fi hop:** we shape the WAN only. Production needs AP integration (DSCP → 802.11 access category mapping, airtime fairness, Høiland-Jørgensen et al., USENIX ATC '17) and testing on real radios.
2. **Hardware offload:** software shaping bypasses NIC/SoC flow offload; gigabit rates on CPE hardware need offload-aware design and profiling.
3. **Classifier generalisation:** trained on synthetic flows; needs ethically collected real-traffic evaluation.
4. **Scale & certification:** no long-duration soak tests, no ISP/regulatory certification, single-household scope.
5. **Security:** the localhost API has token auth only; production needs device auth, signed updates and threat modelling.

**Roadmap:** port to an OpenWrt/RDK-B reference gateway → AP integration for the Wi-Fi hop → field trial with consenting households.

**Close:** "Everything on these slides is reproducible: {{REPO_URL}}, `sudo ./demo.sh all`."

---

# 3-Minute Video Storyboard (same numbers as the deck)

| Time | Show | Say |
|---|---|---|
| 0:00–0:15 | Title + testbed diagram | Problem in one sentence; "everything here runs live on Linux." |
| 0:15–0:40 | Terminal: `sudo ./demo.sh reset` then `tc -s qdisc` | Namespaces, emulated ISP bottleneck, nothing up our sleeve. |
| 0:40–1:20 | **S2 live:** drop 100→20 Mbps. Dashboard latency chart: static CAKE spikes; switch to PathQoS, rate re-clamps | Headline numbers 1 & 2. |
| 1:20–1:55 | **Intent:** `curl POST /intents work-call 1 min`, start ISO download, call stays flat, bulk keeps flowing; lease expires → policy restored | Headline number 3; no starvation. |
| 1:55–2:25 | **Fault injection:** push bad policy → verifier rolls back; `kill` controller → watchdog restores safe state | Bounded, observable, reversible. |
| 2:25–2:50 | `report.html`: 3×4 results grid + classifier vs rules | AI vs deterministic, answered with data. |
| 2:50–3:00 | Limitations line + repo URL | "Reproduce it with one command." |

---

# Claim → Evidence Map (check before submitting)

| Claim | Produced by |
|---|---|
| Headline numbers (Slide 1) | `results/summary.json` from `demo.sh all` |
| Classifier F1 / ECE | `make eval-classifier` |
| Estimator error / re-convergence | `demo.sh s2` |
| Rollback / watchdog times | `make test-faults` |
| CPU overhead | `demo.sh` pidstat log |
| No payload access | `tests/test_privacy.py` |

If a row has no artefact, the claim comes out of the deck.

---

# Likely Judge Questions — have answers ready

1. *"Why not just run cake-autorate?"* — It adapts the rate only. We add classification, intent leases with floors, and verify/rollback, and we compare against an adaptive rules-only arm.
2. *"How is a late packet defined?"* — One-way delay > {{LATE_MS}} ms or lost, measured with irtt timestamps in synchronised namespaces (same host clock).
3. *"Why does adaptation take seconds?"* — We need {{K}} confirming samples to avoid flapping. The stability numbers are on Slide 5.
4. *"Is MOS real?"* — No. It's an E-model estimate from network parameters, labelled as such.
5. *"What if the classifier is wrong?"* — Low confidence falls back to Best-Effort, which is safe, and users can override.
6. *"What happens if your controller crashes mid-change?"* — The watchdog restores the safe config. That's shown in the video at 1:55.
