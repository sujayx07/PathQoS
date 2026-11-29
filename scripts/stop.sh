#!/usr/bin/env bash
# Stop the daemon and watchdog, kill leftover traffic generators and remove the testbed namespaces.
cd "$(dirname "$0")/.."
pkill -TERM -f "[p]athqos.controller.watchdog" 2>/dev/null || true
pkill -TERM -f "[p]athqos.controller.daemon" 2>/dev/null || true
sleep 1
pkill -f "[p]athqos.traffic.gen" 2>/dev/null || true
pkill -f "[i]perf3 -s -D -B" 2>/dev/null || true
for ns in pq-client pq-router pq-isp pq-server; do ip netns del "$ns" 2>/dev/null || true; done
rm -f /run/pathqos/heartbeat
echo "stopped"
