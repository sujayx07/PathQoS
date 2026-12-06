# PathQoS — Round 2 Deck (Case Study 3)

Content for the 10-slide Teliport S4 template. Every number below is copied from `results/summary.json`, `results/classifier_eval.json` and `results/faults.json` (batch finished 2026-11-29: 5 arms × 3 scenarios; S1 seeds 1–3, S2 and S3 seed 1; 3 A/A runs). Settings are labelled **design parameter**. If you re-run `./demo.sh all`, update the numbers from the new `summary.json`, never by hand.

## Rules for this deck

1. **Problem first, then solution, then proof.** Each slide title is a claim; the slide proves it.
2. **Print the results that aren't wins too.** Static CAKE ties PathQoS in S1, and rules-only has a lower S2 peak. Saying so is what makes the wins believable.
3. **Settings are not results.** τ = 0.75, the 5 ms rollback margin, the 10 % floor and the like are choices, not measurements.
4. **The deck, the video and the dashboard demo show the same headline numbers** (Slide 1).
5. **Only what runs.** If it isn't in the repo and the demo, it goes on Slide 10 as future work.

## Headline numbers (use these everywhere)

| # | Claim | Number | Compared with |
|---|---|---|---|
| H1 | Calls survive a line drop | **5.0 %** late call packets while the line is at 20 Mbps | static CAKE **99.9 %**, FIFO **100 %** |
| H2 | It re-tunes itself | call delay back under deadline **3.2 s** after the drop | static CAKE and FIFO **never** |
| H3 | AI protects the whole house | lowest TV **10.6 Mbps** with gaming at **20.3 ms** | rules-only starves a TV to **3.1 Mbps** |

---

## Slide 1 — Title

**Title:** PathQoS
**Subtitle:** An intent-aware, self-verifying QoS controller for mixed home broadband traffic
**Line:** Built and demonstrated on Linux · Case Study 3 · Team {{TEAM}} · College {{COLLEGE}} · Members {{NAMES}}

**Speaker notes:** "One download shouldn't freeze every call in the house. PathQoS keeps the shaper matched to the real line, lets a user protect a call for a while, and checks every change it makes. Every number you'll see is measured on our Linux testbed and regenerates with one command."

---

## Slide 2 — Problem → solution

**Title:** One download, and every call in the house freezes

**Problem (left, three lines, user language first):**
1. **Big downloads bury calls.** Routers queue everything in one line. Unmanaged, **95.1 %** of call packets arrive late in the first 30 s of an ISO download (S1, FIFO).
2. **The line speed changes, the router doesn't.** A shaper set for 100 Mbps keeps sending when the line drops to 20 Mbps, so the queue moves into the modem: **99.9 %** of call packets late under static CAKE (S2).
3. **Nothing says what matters now, and nothing checks.** Device priority is permanent and blind; a bad change is never noticed or undone.

**Solution (right, one line each, mapped to the same three):**
1. Classify traffic from headers only and give calls and games their own class → **0.0 %** late, MOS **4.37** (from 1.02).
2. Measure delay every 50 ms and re-tune the shaper → **5.0 %** late, recovered in **3.2 s**.
3. Time-limited intent leases with a bulk floor, and a snapshot → apply → verify → rollback loop → bad change undone in **0.07 s**.

**What exists (small table, bottom):**

| Approach | Does well | Leaves open |
|---|---|---|
| Default FIFO | Zero overhead | Bufferbloat under load |
| OpenWrt SQM (CAKE, fq_codel) | Flow isolation, AQM | Rate entered by hand |
| cake-autorate | Delay-based rate adaptation | No intent, classes or verify/rollback |
| Router-SoC "smart QoS" | Sensing, classification | Closed vendor stack |
| LibreQoS | CAKE per subscriber at ISP scale | Operator side, no in-home intent |

**Visual:** the same Without / With chart as the landing page hero (S2 call delay, FIFO vs PathQoS), or the S2 plot from `results/`.

**Speaker notes:** "We build on CAKE and fq_codel, we don't replace them. What's new is the controller around them."

---

## Slide 3 — Architecture

**Title:** Six modules, each testable on its own

**Visual (two bands, as the brief asks: device → edge → network → data → analytics → UI):**
- **Data plane (Linux kernel):** Home devices (client ns) → Edge router (nftables marks · HTB + fq_codel) → Emulated ISP (tbf + netem, deep modem buffer) → Servers (server ns)
- **Control plane (user space):** C1 Observe → C2 Classify → C3 Estimate → C4 Decide → C5 Enforce + Verify, with C6 Watchdog as a separate process
- **Data:** append-only SQLite event log · **UI:** live dashboard + REST intent API

| Module | Input → output | States | On failure → safe action | Success condition |
|---|---|---|---|---|
| C1 Flow observer | conntrack + headers → per-flow features | new → tracked → expired | no samples → flow stays Unknown | features ready after 3 s |
| C2 Classifier | features → class + confidence | unknown → classified → user-pinned | confidence < τ → Best-Effort | macro-F1 vs rules baseline |
| C3 Capacity estimator | delay probes + throughput → link rate | steady → backing off → probing up | no probe replies → hold last rate | median error 4.8 % vs emulator |
| C4 Policy + intent | classes, rate, leases → candidate plan | lease: requested → active → expired | out of bounds → rejected with reason | bulk never below floor |
| C5 Enforcer + verifier | plan → tc/nft change → keep or revert | snapshot → applied → verified → committed | verify fails → restore snapshot | read-back matches; p95 within margin |
| C6 Watchdog | controller heartbeat → safe state | healthy → missed → restored | no heartbeat 1.5 s → static safe config | safe state in 1.6 s |

Tests: `tests/test_estimator.py`, `test_policy.py`, `test_faults.py`, `test_privacy.py` (`./demo.sh test`).

---

## Slide 4 — Observe: classify without reading payloads

**Title:** Classify from headers only, show the confidence, and prove the AI helps

**Left (pipeline):** Packet headers (IPv4/IPv6 incl. extension headers; payload dropped before feature extraction) → Flow features (packet-size stats, inter-arrival variance, up/down ratio, rate, protocol, port range, DSCP) → Class + confidence (Call · Gaming · Streaming · Bulk · Unknown) → Confidence gate (τ = 0.75, design parameter: below it → Unknown → Best-Effort).

**User correction:** `PUT /api/flows/{id}/class` pins a flow or device to a class; the override always wins and is written to the event log.

**Right (the AI answer):**

| Measured | Rules | ML (random forest, 200 trees + isotonic calibration) |
|---|---|---|
| Macro-F1, held-out synthetic flows (n = 1,800) | 0.55 | **0.96** |
| Unknown / abstention rate | 26 % | **8 %** |
| Calibration error (ECE) | n/a | **0.015** |
| Live class accuracy in S3 | 11 % | **56 %** |
| **Downstream: lowest TV throughput in S3** | **3.1 Mbps** (a TV starved) | **10.6 Mbps** |
| Downstream: demand-normalised Jain in S3 | 0.68 | **0.96** |
| Downstream: call p95 in S1 | 10.4 ms | 10.6 ms (no gain) |

**Takeaway line:** "ML doesn't make calls faster; ports already catch calls. It stops the rules engine misreading TV streams as bulk and starving a TV."

**Cost and scope (small print):** inference ≈ 103 ms per flow, and the controller uses ~10–15 % of one core vs ~1.5 % without classification. Labels come from our own open generators; accuracy on real household traffic is not established. S3 is one seed.

**Speaker notes:** "The brief asks whether AI improves a measurable outcome. In S1 it doesn't, and we show that. In S3 it does: rules starve one TV to 3 Mbps, the model keeps every TV above 10."

---

## Slide 5 — Estimate: keep the shaper matched to the line

**Title:** When the line drops, PathQoS re-tunes; a static shaper never does

**Left (method, design parameters):**
1. **Probe** one-way delay across the bottleneck every 50 ms (one host clock, so one-way delay is valid).
2. **Back off:** delay above baseline + 15 ms for 4 samples in a row → rate = delivered rate × 0.95.
3. **Probe up:** high load and low delay → +5 % steps growing to +25 %, capped at the plan rate (min 5 Mbps).
4. **Apply:** shaper = 92 % of the estimate, read back from the kernel after every change.
5. **Catch the onset:** unclassified flows above 8 Mbps go to Bulk before their 3 s feature window ends.

**Right (visual):** S2 plot, line rate vs shaper rate vs call delay, 100 → 20 → 100 Mbps.

**Table (all five arms: don't show only static CAKE):**

| S2, 100 → 20 → 100 Mbps | FIFO | Static CAKE | Adaptive CAKE | Rules-only | PathQoS |
|---|---|---|---|---|---|
| Late call packets while at 20 Mbps | 100 % | 99.9 % | 12.0 % | **4.2 %** | 5.0 % |
| Time to recover | never | never | never | **2.2 s** | 3.2 s |
| Peak call delay | 1360 ms | 810 ms | 186 ms | **121 ms** | 758 ms |
| Estimate error, steady state | n/a | n/a | 4.9 % | 5.1 % | **4.8 %** |
| Rate changes per minute | 0 | 0 | 16 | 16 | 16 |

**Footnote:** one seed per arm. The peak is a single worst packet; late-packet share is the steadier measure. Rules-only and PathQoS share the same estimator; the peak gap is being re-run with 3 seeds.

**Speaker notes:** "Static shaping is excellent until the line changes. Then 99.9 % of call packets are late and it never recovers. Our estimator brings the call back in about 3 seconds. We wait for 4 confirming samples on purpose so the rate doesn't flap."

---

## Slide 6 — Decide: intent is a lease, not a permanent priority

**Title:** Protect a work call for 45 minutes without starving the house

**State machine:** Requested → Validated → Active (TTL countdown on the dashboard) → Expired / revoked → Baseline restored. Validation fails → rejected or downgraded, with the reason.

**API:**
```
POST /api/intents   {"device": "laptop-01", "goal": "work-call", "ttl_min": 45}
201 Created         {"lease_id": "L-0042", "reserved_mbps": 4.0}
DELETE /api/intents/L-0042        # revoke early
POST /api/intents/L-0042/extend   # extend
```

**Bounds (design parameters):** protected traffic ≤ 60 % of the estimated rate · TTL ≤ 240 min · ≤ 4 leases · bulk keeps ≥ 10 % via a guaranteed HTB class rate (ceil = full link).

**Measured, S3 (3 TVs streaming + a game console, PathQoS):** gaming p95 RTT **20.3 ms** (FIFO 339 ms) · lowest TV **10.6 Mbps** (static CAKE 8.1) · demand-normalised Jain **0.96** · bulk stayed above its floor.

---

## Slide 7 — Enforce and verify

**Title:** Every change is tested before it is kept

**Flow:** 1 Snapshot (tc qdiscs, classes, filters and the nft ruleset as JSON, hashed) → 2 Apply (tc / nft over netlink) → 3 Read back (kernel state vs intended plan) → 4 Verify (interactive p95 over a 2 s window vs the pre-change value) → 5 Keep or revert (worse by more than the 5 ms rollback margin → restore the snapshot).

**Real commands:**
```
tc -j qdisc show dev r-lan > snap/qdisc.json      # snapshot
nft -j list ruleset > snap/nft.json
tc class change dev r-lan classid 1:1 htb rate 18.4mbit   # apply
tc -j class show dev r-lan                         # read back
```

**Rules:** no single-sample rollbacks (windowed p95 only) · multi-step changes revert together from the snapshot (coordinated, not an atomic kernel transaction) · a separate watchdog restores a known-safe static config if the heartbeat stops for 1.5 s · IPv4 and IPv6 handled the same (nftables `inet`; the S1 call runs over IPv6) · out-of-bounds rates are rejected by the shield before any kernel change.

**Measured (fault injection, 1 trial each):**

| Fault | Result |
|---|---|
| Harmful shaper rate | detected in **2.0 s** (p95 10.2 → 60.7 ms), previous plan restored in **0.07 s**, read-back confirmed |
| Controller killed | watchdog restored the safe state in **1.6 s** |
| Out-of-bounds rate | rejected, kernel never touched |

**Small print:** the 5 ms rollback margin is a design parameter; the measured A/A noise band is 0.036 ms, so the margin is conservative.

---

## Slide 8 — Results

**Title:** Three scenarios, five modes, the same seeds

**Subtitle:** Median of paired-seed runs (S1: 3 seeds; S2, S3: 1 seed). A/A noise band 0.036 ms. Where static CAKE already wins, we say so.

| Scenario | Metric | FIFO | Static CAKE | Adaptive CAKE | Rules-only | PathQoS |
|---|---|---|---|---|---|---|
| **S1** ISO + work call | Call p95 one-way delay (ms) | 168.4 | 10.6 | 10.6 | 10.4 | 10.6 |
| | Late call packets, first 30 s (%) | 95.1 | 0.0 | 0.0 | 0.0 | 0.0 |
| | Bulk throughput (% of link) | 93 | 88 | 85 | 85 | 85 |
| | Voice MOS (E-model estimate) | 1.02 | 4.37 | 4.37 | 4.37 | 4.37 |
| **S2** 100 → 20 Mbps | Late call packets during drop (%) | 100 | 99.9 | 12.0 | 4.2 | **5.0** |
| | Time to recover (s) | never | never | never | 2.2 | **3.2** |
| | Peak call delay (ms) | 1360 | 810 | 186 | 121 | 758 |
| **S3** 3 TVs + gaming | Gaming p95 RTT (ms) | 339.5 | 20.5 | 20.5 | 20.3 | **20.3** |
| | Lowest TV throughput (Mbps) | 9.1 | 8.1 | 7.8 | 3.1 | **10.6** |
| | Demand-normalised Jain | 0.99 | 0.97 | 0.97 | 0.68 | **0.96** |
| **Cost** | Controller CPU (% of one core, mean of S1–S3) | 1.4 | 1.4 | 1.5 | 11.0 | 11.7 |

**Read-out line (put it on the slide):** "S1: any shaper fixes a steady download; static CAKE ties us. S2: only the adaptive modes recover. S3: the ML classifier is what stops a TV being starved. The price is CPU."

**Definitions (small print):** late = misses the playout deadline (calls 100 ms one-way, games 100 ms round trip) or lost · MOS = ITU-T G.107 E-model estimate, not a listening test · demand-normalised Jain = Jain's index on throughput ÷ max-min fair share · one-way delay is valid because all namespaces share one host clock.

---

## Slide 9 — Reproducible, observable, compliant

**Title:** One command regenerates every number in this deck

**Left:** terminal block
```
$ sudo ./demo.sh all
[1/5] reset namespaces and qdiscs
[2/5] apply impairment from scenarios/*.yaml
[3/5] run 5 arms × 3 scenarios × 1–3 seeds
[4/5] collect metrics to CSV + event log
[5/5] write results/report.html and results/summary.json
```
Also: `./demo.sh check` (prerequisites) · `test` (unit tests) · `train` (classifier) · `report` · `serve` (API + dashboard). Full batch ≈ 32 min.

**Left (new, the brief asks for a dashboard):** screenshot of `/dashboard` (`deck_build/dashboard.png`). It shows live delay, capacity vs estimate vs shaper, throughput, modem queue depth, active leases, per-flow class and confidence, and the policy change history.

**Right (brief constraint → evidence):**

| Brief constraint | How PathQoS meets it |
|---|---|
| No decryption | Headers only; `tests/test_privacy.py` asserts no payload byte reaches the extractor |
| Open enforcement | Linux tc (HTB, fq_codel, CAKE), nftables |
| IPv4 and IPv6 | nftables `inet` family; S1 call over IPv6 |
| Rollback, no starvation | Snapshot restore, watchdog, HTB bulk floor |
| Confidence + correction | Per-flow confidence; override API |
| Reproducible data | `scenarios/*.yaml`, seeds, `data/flows_synthetic.csv` committed |
| Emulation labelled | ISP = tbf + netem in a namespace, labelled on every chart |
| Licences | `THIRD_PARTY_LICENSES.md`; nothing redistributed |
| Secrets | None committed; `.env.example` values are fictitious; API on localhost with a token |
| Versions | Ubuntu 24.04.5 (WSL2), kernel 6.18.58, iproute2 6.1.0, nftables 1.0.9, Python 3.12.3; pinned in `requirements.txt`, steps in `docs/SETUP.md` |

---

## Slide 10 — Where the prototype ends

**Title:** Where the prototype ends and a product begins

| Built and demonstrated on Linux | Emulated, and labelled as such | Needs real hardware or production work |
|---|---|---|
| Header-only classifier with confidence and override | ISP bottleneck and modem buffer (tbf + netem) | Wi-Fi hop: DSCP → 802.11 access categories, airtime fairness (Høiland-Jørgensen et al., USENIX ATC '17) |
| Delay-based capacity estimator | Link-rate ground truth from our own emulator | Hardware flow offload on CPE chipsets |
| Intent lease API with expiry and admission limits | Call traffic is constant-bitrate UDP, not adaptive WebRTC | On a live ISP link the estimator must infer a queue it cannot see |
| HTB / fq_codel + nftables, IPv4 and IPv6 | All traffic mixes synthetic and seeded | Classifier evaluation on consented real traffic; a cheaper model (103 ms per flow today) |
| Verify, rollback, independent watchdog | Devices are addresses in one namespace | Upload adaptation (fixed at 90 % today), soak tests, certification, per-device auth, signed updates |
| Dashboard and one-command experiments | | |

**Roadmap:** port to an OpenWrt / RDK-B gateway → AP integration for the Wi-Fi hop → field trial with consenting households.

**Close:** Repo {{REPO_URL}} · Reproduce: `sudo ./demo.sh all`

---

# Before you submit (gaps found against the brief)

| Gap | Why it matters | Fix |
|---|---|---|
| S2 and S3 are 1 seed | "Median of 1 run" invites the question "is that luck?" | Re-run S2 and S3 with seeds 1–3 (`./demo.sh all`), update Slides 5 and 8 |
| PathQoS S2 peak 758 ms vs rules-only 121 ms | A judge reading Slide 8 will ask | Re-run first; if it holds, find the cause before claiming it |
| Jitter and loss not reported separately | The brief scores "latency, jitter and packet loss" and the dashboard should show jitter and loss | Add call jitter (p95 of delay variation) and loss % to `pathqos/eval/metrics.py` and the dashboard |
| Fairness metric under-sold | Jain across 3 TVs is 1.00 for every arm, so it says nothing | Use demand-normalised Jain (done above) |
| Fault tests: 1 trial | Rollback times from one trial | Run `test_faults` 5×, report the median |
| Team, college, repo still XX | | Fill in Slide 1 and Slide 10 |

# Claim → evidence map

| Claim | Produced by |
|---|---|
| All scenario numbers | `results/summary.json` from `./demo.sh all` |
| Classifier F1, ECE, abstention | `results/classifier_eval.json` from `./demo.sh train` |
| Rollback and watchdog times | `results/faults.json` (`tests/test_faults.py`) |
| A/A noise band | `summary.json` → `aa` |
| No payload access | `tests/test_privacy.py` |
| CPU overhead | `controller_cpu_pct` per run in `summary.json` |

If a row has no artefact, the claim comes out of the deck.

# 3-minute video (same numbers as the deck)

| Time | Show | Say |
|---|---|---|
| 0:00–0:15 | Landing page hero, toggle Without → With | The problem in one sentence |
| 0:15–0:40 | `/system#testbed` topology | Real Linux namespaces; the ISP is emulated and labelled |
| 0:40–1:20 | `/dashboard`: static CAKE, line 100 → 20 Mbps, then PathQoS | H1 and H2 |
| 1:20–1:50 | `/dashboard#leases`: work-call lease, ISO download, call stays flat, lease expires | Intent without starvation |
| 1:50–2:20 | Bad-rate fault → rollback in `/policy` change history; kill controller → watchdog | Bounded, observable, reversible |
| 2:20–2:50 | `/experiments`: results grid + classifier vs rules (S3 TV starvation) | H3: the AI answer, with data |
| 2:50–3:00 | Limitations line + repo | "Reproduce it with one command." |

# Likely judge questions

1. *Why not just run cake-autorate?* It adapts the rate only. We add classification, intent leases with floors and verify/rollback, and we test against an adaptive arm without them.
2. *Your ML didn't improve call delay.* Correct, in S1 it ties. It matters in S3, where rules misclassify streams and starve a TV (3.1 vs 10.6 Mbps).
3. *Why is the PathQoS S2 peak higher than rules-only?* One seed; the late-packet share is close (5.0 vs 4.2 %). Being re-run with 3 seeds. (Update once re-run.)
4. *Why does adaptation take seconds?* 4 confirming samples to avoid flapping; 16 rate changes per minute during the transition.
5. *Is the MOS real?* No, it's an E-model estimate, labelled as one.
6. *What if the classifier is wrong?* Below τ it falls back to Best-Effort, and the user can override.
7. *What if the controller crashes mid-change?* The watchdog restores the safe config in 1.6 s; it's in the video.
8. *Why 15 % CPU?* Per-flow ML inference (~103 ms per flow) in Python. A product would batch it or use a smaller model.
