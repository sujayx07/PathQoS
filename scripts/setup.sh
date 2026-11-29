#!/usr/bin/env bash
# One-time setup on Ubuntu 24.04 (native or WSL2). Installs packages, the Python venv, and,
# if the running kernel lacks the CAKE qdisc (stock WSL2 kernels do), builds sch_cake.ko
# from the matching Microsoft WSL kernel source.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "run with sudo"; exit 1; }
cd "$(dirname "$0")/.."
export DEBIAN_FRONTEND=noninteractive

echo "== apt packages"
apt-get update -qq
apt-get install -y -qq iproute2 nftables iperf3 conntrack ethtool python3-venv python3-pip sysstat jq \
  build-essential bc flex bison libelf-dev libssl-dev git dwarves >/dev/null

echo "== python venv (/opt/pathqos-venv)"
python3 -m venv /opt/pathqos-venv
/opt/pathqos-venv/bin/pip install -q --upgrade pip
/opt/pathqos-venv/bin/pip install -q -r requirements.txt

echo "== kernel modules"
cat > /etc/modules-load.d/pathqos.conf <<'EOF'
sch_cake
sch_htb
sch_netem
sch_tbf
sch_fq_codel
cls_fw
nft_ct
EOF
for m in sch_htb sch_netem sch_tbf sch_fq_codel cls_fw nft_ct; do modprobe "$m"; done

if ! modprobe sch_cake 2>/dev/null; then
  K="$(uname -r)"
  if [[ "$K" != *microsoft* ]]; then
    echo "sch_cake missing on a non-WSL kernel: install your distro's linux-modules-extra-$K package"; exit 1
  fi
  TAG="linux-msft-wsl-${K%%-*}"
  echo "== building sch_cake.ko for $K from microsoft/WSL2-Linux-Kernel tag $TAG (one-off, ~10 min)"
  mkdir -p /opt/kbuild && cd /opt/kbuild
  [ -d src ] || git clone --depth 1 --branch "$TAG" https://github.com/microsoft/WSL2-Linux-Kernel.git src
  cd src
  zcat /proc/config.gz > .config
  sed -i 's/^# CONFIG_NET_SCH_CAKE is not set/CONFIG_NET_SCH_CAKE=m/' .config
  make olddefconfig >/dev/null
  make -j"$(nproc)" modules_prepare >/dev/null
  make -j"$(nproc)" M=net/sched KBUILD_MODPOST_WARN=1 modules >/dev/null
  mkdir -p "/lib/modules/$K/extra"
  cp net/sched/sch_cake.ko "/lib/modules/$K/extra/"
  depmod -a
  modprobe sch_cake
  cd - >/dev/null
fi
echo "== done"; /opt/pathqos-venv/bin/python -m pathqos.netbed.deps
