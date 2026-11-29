#!/usr/bin/env bash
# PathQoS one-command harness. Run as root inside Linux (or WSL2 Ubuntu 24.04).
#
#   sudo ./demo.sh check      dependency report (commands, kernel modules, versions)
#   sudo ./demo.sh test       unit + privacy + fault-injection tests
#   sudo ./demo.sh train      regenerate the synthetic dataset and retrain the classifier
#   sudo ./demo.sh s1|s2|s3   run one scenario across all five arms (1 seed)
#   sudo ./demo.sh all        test -> train (if needed) -> 5 arms x 3 scenarios x SEEDS + A/A -> report
#   sudo ./demo.sh report     rebuild results/summary.json and results/report.html from existing runs
#   sudo ./demo.sh serve      live daemon + watchdog + API on 127.0.0.1:8000 (dashboard: npm run dev)
#   sudo ./demo.sh stop       stop daemon/watchdog and remove the testbed namespaces
#   sudo ./demo.sh reset      stop + rebuild an idle testbed
#
# Environment: SEEDS (default 3), AA (default 5), PATHQOS_PYTHON (default /opt/pathqos-venv/bin/python)
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" -eq 0 ] || { echo "PathQoS needs root for tc/nft inside the testbed namespaces: sudo $0 $*"; exit 1; }
export PYTHONPATH="$PWD${PYTHONPATH:+:$PYTHONPATH}"
PY="${PATHQOS_PYTHON:-/opt/pathqos-venv/bin/python}"
[ -x "$PY" ] || PY=python3
SEEDS="${SEEDS:-3}"
AA="${AA:-5}"
mkdir -p /run/pathqos results

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

cmd="${1:-help}"
case "$cmd" in
  check)  "$PY" -m pathqos.netbed.deps ;;
  test)   step "tests"; "$PY" -m pytest -q tests ;;
  train)  step "train classifier"; "$PY" -m pathqos.eval.train ;;
  s1|s2|s3)
    declare -A NAME=([s1]=s1_iso_call [s2]=s2_wan_drop [s3]=s3_tv_gaming)
    bash scripts/stop.sh >/dev/null
    [ -f models/classifier.pkl ] || "$PY" -m pathqos.eval.train
    step "scenario ${NAME[$cmd]}: all arms, seed 1"
    "$PY" -m pathqos.eval.runner --scenarios "${NAME[$cmd]}" --seeds 1 --aa 0 ;;
  all)
    bash scripts/stop.sh >/dev/null
    step "dependency check"; "$PY" -m pathqos.netbed.deps
    step "tests"; "$PY" -m pytest -q tests
    [ -f models/classifier.pkl ] || { step "train classifier"; "$PY" -m pathqos.eval.train; }
    step "experiments: 5 arms x 3 scenarios x $SEEDS seeds + $AA A/A runs (fresh testbed per run)"
    "$PY" -m pathqos.eval.runner --seeds "$SEEDS" --aa "$AA" --clean
    step "fault-injection timings"; "$PY" -m pathqos.eval.faults --trials 3
    "$PY" -m pathqos.eval.report
    step "done"; echo "open results/report.html (or the Experiments page of the dashboard)" ;;
  faults) "$PY" -m pathqos.eval.faults --trials 3 && "$PY" -m pathqos.eval.report ;;
  report) "$PY" -m pathqos.eval.report ;;
  serve)  exec bash scripts/serve.sh ;;
  stop)   bash scripts/stop.sh ;;
  reset)  bash scripts/stop.sh >/dev/null; "$PY" -c "from pathqos.config import load_config; from pathqos.netbed import topology as t; t.up(load_config()); print(t.describe())" ;;
  *) sed -n '2,15p' "$0" ;;
esac
