# Known limitations

PathQoS is a reference implementation on an emulated testbed. This is where it stops and a product would begin.

## Emulated (labelled as such everywhere)

* **ISP link and modem buffer.** The bottleneck is TBF (2 MB buffer) plus netem base delay in a network
  namespace. Line-rate changes are scripted. The estimator's ground truth is our own emulator.
* **Traffic.** All traffic is synthetic and seeded: a video-call model over UDP (constant target bitrate,
  does **not** adapt like real WebRTC), a game model, segment-based video streaming over TCP, and iperf3 for
  bulk downloads. No real application or user traffic was captured.
* **Devices.** "Laptop", "TV-1" etc. are extra addresses in one client namespace, not separate hosts or radios.
* **Kernel module.** On WSL2 the CAKE module is built from Microsoft's kernel source by `scripts/setup.sh`;
  stock distro kernels ship it.

## Not covered by the prototype

* **Wi-Fi hop.** Only the WAN bottleneck is shaped. DSCP → 802.11 access-category mapping and airtime
  fairness (Høiland-Jørgensen et al., USENIX ATC '17) need AP integration and real radios.
* **Invisible ISP queue.** On a real link the estimator infers congestion from delay and delivered rate; it
  cannot observe the modem or DSLAM queue. Cross-traffic from other subscribers is not modelled.
* **Hardware offload.** Software HTB/CAKE bypasses NIC or SoC flow offload; gigabit rates on CPE hardware
  need offload-aware design and profiling. Offloads are disabled on the testbed veths.
* **Classifier generalisation.** The model is trained on synthetic flows. Offline macro-F1 on held-out
  synthetic data is not evidence of accuracy on real household traffic, which would need an ethically
  collected, consented dataset. Live accuracy is reported per run, on the same synthetic generators.
* **Voice MOS.** An ITU-T G.107 E-model estimate with G.711 assumptions, not a listening test, and not a
  video-quality score.
* **Scale and duration.** Single household, runs of about a minute, no soak tests, no certification.
* **Upload adaptation.** The estimator adapts the download direction; upload is shaped at a fixed 90 % of plan.
* **Security.** The API binds to localhost with one shared token. A product needs per-device auth, a
  privileged helper separate from the API process (here one root process runs both, with an allow-listed
  command adapter), signed updates and a threat model.
* **Rollback semantics.** Restoring a multi-command change re-applies the previous plan and reads it back; it
  is coordinated, not an atomic kernel transaction.

## Trade-offs measured (not hidden)

* Delay-based capacity tracking keeps the shaper below the line rate and probes upward periodically, so bulk
  throughput is lower than with a correctly configured static shaper. The report shows the cost per scenario.
* When the line rate is stable and known, a static CAKE shaper is already good; the adaptive controller's gain
  is in the changing-link scenario.
