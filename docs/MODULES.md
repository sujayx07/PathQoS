# PathQoS modules

Six components, each with its own tests. All system commands go through `pathqos/sysexec.py`, which accepts
only argv lists, allow-listed programs and the four testbed namespaces.

| # | Component | Code | Input → output | States | On failure → safe action | Success condition | Tests |
|---|---|---|---|---|---|---|---|
| C1 | Flow Observer | `controller/observer.py`, `controller/features.py` | AF_PACKET frames on the router LAN port, truncated to 128 bytes → per-flow header metadata (sizes, times, direction, ports) | new → tracked → classified → expired (10 s idle) | malformed or truncated frame → ignored; flow without enough samples stays Unknown | features for a flow are ready after the 3 s window; no payload byte stored | `tests/test_privacy.py` |
| C2 | Classifier | `controller/classifier.py`, `eval/train.py` | 14 header features → class + calibrated confidence | unknown → classified → (optionally) user-pinned | confidence < τ (0.75) → Unknown → Best-Effort class; ML model missing → refuses to start in the ML arm | macro-F1 and ECE reported against a rules baseline on the same flows; live accuracy per run | offline eval in `results/classifier_eval.json` |
| C3 | Capacity Estimator | `controller/estimator.py` | probe one-way delay every 50 ms + delivered rate → estimated bottleneck rate | steady → backing off → probing up | no probe replies → no change (holds the last rate); estimate clamped to [min, plan] | estimate tracks the emulated line rate; recovery time and rate changes per minute reported | `tests/test_estimator.py` |
| C4 | Policy engine + intents | `controller/policy.py` | classes, shaper rate, leases → HTB plan (pure function) | lease: requested → validated → active → expired / revoked; rejected | invalid device/goal/TTL or exhausted priority budget → rejected or downgraded with a reason | bulk floor present; guaranteed rates sum to the shaper rate | `tests/test_policy.py` |
| C5 | Enforcer + Verifier | `controller/enforcer.py`, `controller/verifier.py` | plan → tc/nft commands → read-back → measured p95 → commit or roll back | snapshot → applied → read back → verified → committed / rolled back; rejected | shield violation → nothing applied; apply error or read-back mismatch → restore snapshot; p95 worse than pre-change + noise band → restore snapshot | kernel read-back matches plan; interactive p95 within the noise band | `tests/test_faults.py` |
| C6 | Watchdog | `controller/watchdog.py` (separate process) | controller heartbeat file → safe-state restore | healthy → stale → restored (→ controller restarted) | heartbeat older than 1.5 s → apply safe HTB at 15 Mbps, read back, log, restart controller | safe state applied within ~2 s of the last heartbeat | `tests/test_faults.py::test_watchdog_restores_safe_state` |

## Data plane

* Router namespace, download direction: HTB on `r-lan` egress (rate = shaper), four classes
  (interactive prio 0, streaming 1, best-effort 2 default, bulk 3) with fq_codel leaves. Upload: same on `r-wan`.
* Classification reaches the kernel as a **conntrack mark** written by the controller (`conntrack -U`);
  nftables (`inet` family, so IPv4 and IPv6) copies it to the packet mark and sets DSCP; `tc fw` filters map
  marks to HTB classes. Download shaping is on the LAN-side egress so marks set in the forward hook apply.
* Baseline arms use CAKE (`diffserv4 triple-isolate`) or nothing (FIFO).

## Arms

| Arm | Shaper | Rate | Classification | Intents / verify |
|---|---|---|---|---|
| fifo | none (modem buffer fills) | — | — | — |
| static-cake | CAKE | 95 % of plan, fixed | — | — |
| adaptive-cake | CAKE | estimator | — | — |
| rules | HTB + fq_codel | estimator | rules (ports + rate thresholds) | yes |
| pathqos | HTB + fq_codel | estimator | calibrated random forest | yes |

`rules` vs `pathqos` isolates the ML classifier: everything else is identical.

## API (127.0.0.1:8000)

Read: `/api/health`, `/api/system/info`, `/api/topology`, `/api/state`, `/api/telemetry`, `/ws`, `/api/flows`,
`/api/classifier`, `/api/intents`, `/api/policies/current`, `/api/policies/history`, `/api/commands`,
`/api/scenarios`, `/api/scenarios/status`, `/api/results/summary`, `/api/results/report`, `/api/results/runs.csv`,
`/api/results/run`, `/api/events`, `/api/settings`.

State-changing (need `X-PathQoS-Token`): `POST /api/intents`, `DELETE /api/intents/{id}`,
`POST /api/intents/{id}/extend`, `PUT /api/flows/{id}/class`, `POST /api/policies/validate`,
`POST /api/policies/apply`, `POST /api/faults/{invalid-rate|bad-rate|kill-controller}`, `POST /api/arm`,
`POST /api/link`, `POST /api/testbed/reset`, `POST /api/scenarios/run`, `POST /api/scenarios/stop`,
`PUT /api/settings`.
