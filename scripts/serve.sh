#!/usr/bin/env bash
# Start the PathQoS live daemon (testbed + controller + API on 127.0.0.1:8000) and its watchdog.
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo) inside Linux"; exit 1; }
if [ -f .env ]; then set -a; . ./.env; set +a; fi
export PYTHONPATH="$PWD${PYTHONPATH:+:$PYTHONPATH}"
PY="${PATHQOS_PYTHON:-/opt/pathqos-venv/bin/python}"
[ -x "$PY" ] || PY=python3
mkdir -p /run/pathqos
exec "$PY" -m pathqos.controller.daemon "$@"
