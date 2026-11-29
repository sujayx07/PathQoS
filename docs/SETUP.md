# PathQoS setup guide

PathQoS runs on Linux. It was built and tested on **Windows 11 + WSL2 + Ubuntu 24.04**; a native Ubuntu 24.04
machine or VM works the same way (skip the WSL steps).

## Tested versions

| Component | Version |
|---|---|
| WSL | 3.0.5 (kernel 6.18.58.1-microsoft-standard-WSL2) |
| Ubuntu | 24.04.5 LTS |
| iproute2 (`tc`, `ip`) | 6.1.0 |
| nftables | 1.0.9 |
| iperf3 | 3.16 |
| Python | 3.12.3 (packages pinned in `requirements.txt`) |
| Node.js / npm (dashboard, Windows side) | 24.2.0 / 11.6.2 |
| Next.js / React / Recharts | 15.5 / 19.2 / 3.11 (pinned in `package-lock.json`) |

## 1. Get a Linux kernel (Windows only)

PowerShell, once:

```powershell
wsl --update
wsl --install -d Ubuntu-24.04
```

`wsl --update` matters: the older 5.15 WSL kernel has no HTB, netem, TBF or CAKE. The 6.x kernel ships HTB,
netem, TBF, fq_codel and IFB as modules; CAKE is still missing, and `scripts/setup.sh` builds it (step 2).

## 2. Install dependencies (inside Ubuntu)

```bash
cd /mnt/c/Users/<you>/Downloads/PathQoS      # or wherever the repo is
sudo bash scripts/setup.sh
```

This installs the apt packages, creates `/opt/pathqos-venv` with the pinned Python packages, configures the
kernel modules to load at boot, and, on WSL kernels without CAKE, builds `sch_cake.ko` from Microsoft's
WSL kernel source for the exact running version (one-off, about 10 minutes). It ends with a dependency report;
every line must read `available` or `loaded`.

## 3. Verify

```bash
sudo ./demo.sh check     # dependency report
sudo ./demo.sh test      # 26 tests: privacy boundary, policy, estimator, and fault injection on the real testbed
```

## 4. Reproduce the results

```bash
sudo ./demo.sh all                 # 5 arms x 3 scenarios x 3 seeds + 5 A/A runs, about 60 minutes
SEEDS=10 AA=20 sudo -E ./demo.sh all   # the larger final run
```

Every run builds a fresh testbed. Output: `results/summary.json`, `results/report.html`, `results/runs.csv`,
and per-run `metrics.json`, `telemetry.csv`, `call_series.json` under `results/runs/`.
The impairments and traffic for each scenario are in `scenarios/*.yaml`; seeds make runs repeatable.
One scenario on its own: `sudo ./demo.sh s2`.

## 5. Live demo with the dashboard

Inside Ubuntu:

```bash
cp .env.example .env               # fictitious local token; change it if you like
sudo ./demo.sh serve               # testbed + controller + watchdog + API on 127.0.0.1:8000
```

On Windows (or the same Linux box), in the repo folder:

```powershell
npm install
npm run dev
```

Open http://localhost:3000. WSL2 forwards `127.0.0.1:8000` to Windows automatically.
Stop everything with `sudo ./demo.sh stop`. The live daemon and the batch runner both use the testbed
namespaces, so `demo.sh all` stops the daemon first.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `modprobe: FATAL: Module sch_cake not found` | Re-run `sudo bash scripts/setup.sh`. After a `wsl --update` that changes the kernel version, the module must be rebuilt. |
| Dashboard shows "Controller offline" | `sudo ./demo.sh serve` is not running, or `.env` tokens differ between the daemon and the dashboard. |
| 401 on buttons | `NEXT_PUBLIC_PATHQOS_TOKEN` in `.env` must equal `PATHQOS_TOKEN`; restart `npm run dev` after editing. |
| WSL background jobs die when a terminal closes | Keep one WSL terminal open while the daemon runs. |
