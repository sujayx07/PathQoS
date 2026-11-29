# Architecture

```mermaid
flowchart LR
  subgraph DEVICE["Device layer (pq-client namespace)"]
    L[laptop · call]:::dev
    T[tv-1..3 · streaming]:::dev
    G[console · gaming]:::dev
    D[desktop · downloads]:::dev
  end

  subgraph EDGE["Edge: home router (pq-router namespace, Linux kernel)"]
    NFT["nftables inet<br/>ct mark → meta mark, DSCP"]
    HTB["HTB + fq_codel per class<br/>r-lan egress (download)<br/>r-wan egress (upload)"]
    CAP["AF_PACKET capture<br/>128-byte snaplen"]
  end

  subgraph NET["Network (emulated)"]
    ISP["pq-isp: tbf line rate<br/>2 MB modem buffer"]
    SRV["pq-server: servers, CDN<br/>netem base delay"]
  end

  subgraph CTRL["Control plane (Python, root, localhost)"]
    C1[C1 Observer] --> C2[C2 Classifier]
    C3[C3 Estimator]
    C4[C4 Policy + intents]
    C5[C5 Enforcer + Verifier]
    C2 --> C4
    C3 --> C4 --> C5
  end
  WD[C6 Watchdog<br/>separate process]

  subgraph DATA["Data & analytics"]
    DB[(SQLite<br/>append-only events)]
    RES[results/: runs, summary.json,<br/>report.html]
  end

  subgraph UI["User interface"]
    API[FastAPI REST + WebSocket<br/>127.0.0.1:8000]
    DASH[Next.js console<br/>localhost:3000]
  end

  DEVICE <--> EDGE <--> ISP <--> SRV
  CAP -. headers only .-> C1
  SRV -. probe 20/s .-> C3
  C5 -- "tc / nft / conntrack<br/>(allow-listed argv)" --> HTB
  C5 --> NFT
  C5 --> DB
  C4 --> DB
  WD -- heartbeat check --> C5
  WD -- safe config --> HTB
  CTRL --> API --> DASH
  DB --> API
  RES --> API
  classDef dev fill:#EEF3F9,stroke:#D9E2EE
```

## Control loop

1. **Observe** — C1 reads header bytes only and builds flows; telemetry samples queue backlog and throughput.
2. **Estimate** — C3 receives a probe every 50 ms through the ISP queue. Four samples in a row 15 ms above
   the baseline mean the queue is forming upstream: the estimate drops to the delivered rate × 0.95.
   Low delay under high load: it probes upward in growing steps, capped at the subscribed plan rate.
3. **Decide** — C2 labels each flow once (after 3 s); C4 merges labels, active leases and the estimate into
   an HTB plan, a pure function checked by the safety shield.
4. **Enforce** — C5 writes conntrack marks and tc classes through the restricted adapter.
5. **Verify** — for structural changes (lease on/off, manual or injected policies): snapshot, apply, read back,
   measure the interactive p95 for 2 s, then commit or restore. Rate updates from the estimator are read back.
6. **Recover** — C6 restores a known-safe configuration if the controller stops heartbeating.

## Where things run

| Piece | Where | Privilege |
|---|---|---|
| Testbed, controller, watchdog, API | Linux (WSL2 Ubuntu 24.04) | root (tc/nft in namespaces); API bound to 127.0.0.1, token on writes |
| Dashboard | Windows or Linux, `npm run dev` | user |
| Batch experiments | Linux, `sudo ./demo.sh all` | root |
