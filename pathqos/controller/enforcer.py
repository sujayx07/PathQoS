"""C5 Enforcer: turns a validated plan into tc/nftables state in the router namespace.

Every change can be snapshotted, read back from the kernel and restored. Restoring a
multi-step change is a coordinated re-application of the previous plan, not an atomic
kernel transaction; read-back after restore confirms the result.
"""
from __future__ import annotations

import hashlib
import json
import re
import time

from ..config import CLASS_MARK, LAN_IF, NS_ROUTER, PROBE_PORT, WAN_IF, Config
from ..sysexec import CommandError, run
from .policy import HTB_CLASSES

DEVS = {"dl": LAN_IF, "ul": WAN_IF}
SYSTEM_MARK = 5
MARK_TO_HTB = {CLASS_MARK["call"]: "1:10", CLASS_MARK["gaming"]: "1:10", CLASS_MARK["streaming"]: "1:20",
               CLASS_MARK["bulk"]: "1:40", SYSTEM_MARK: "1:10"}
DSCP = {CLASS_MARK["call"]: "ef", CLASS_MARK["gaming"]: "ef", CLASS_MARK["streaming"]: "af41",
        CLASS_MARK["bulk"]: "cs1", SYSTEM_MARK: "ef"}

NFT_RULESET = f"""
table inet pathqos {{
  chain classify {{
    type filter hook forward priority -150; policy accept;
    udp dport {PROBE_PORT} ct mark set {SYSTEM_MARK}
    udp sport {PROBE_PORT} ct mark set {SYSTEM_MARK}
    meta mark set ct mark
""" + "".join(
    f"    meta mark {m} ip dscp set {d}\n    meta mark {m} ip6 dscp set {d}\n" for m, d in DSCP.items()
) + """  }
}
"""


def _tc(*args: str, check: bool = True):
    return run(["tc", *args], ns=NS_ROUTER, check=check, quiet=args[:1] in (("-j",), ("-s",)))


_UNITS = {"bit": 1, "kbit": 1e3, "mbit": 1e6, "gbit": 1e9}
_CLASS_RE = re.compile(r"^class htb (\S+) .*?rate (\S+) ceil (\S+)")
_SENT_RE = re.compile(r"Sent (\d+) bytes (\d+) pkt \(dropped (\d+), overlimits (\d+)")
_BACKLOG_RE = re.compile(r"backlog (\d+)b")


def _to_mbps(s: str) -> float:
    m = re.match(r"([\d.]+)([A-Za-z]+)", s)
    if not m:
        return 0.0
    return float(m.group(1)) * _UNITS.get(m.group(2).lower(), 1) / 1e6


def parse_htb_classes(text: str) -> dict:
    """iproute2 6.1 has no JSON for `tc class show`, so parse the text form."""
    out, cur = {}, None
    for line in text.splitlines():
        m = _CLASS_RE.match(line.strip())
        if m:
            cur = out[m.group(1)] = {"handle": m.group(1), "rate_mbps": _to_mbps(m.group(2)),
                                     "ceil_mbps": _to_mbps(m.group(3)), "bytes": 0, "packets": 0,
                                     "drops": 0, "backlog": 0}
            continue
        if cur is None:
            continue
        s = _SENT_RE.search(line)
        if s:
            cur.update(bytes=int(s.group(1)), packets=int(s.group(2)), drops=int(s.group(3)))
        b = _BACKLOG_RE.search(line)
        if b:
            cur["backlog"] = int(b.group(1))
    return out


def _mbit(v: float) -> str:
    return f"{max(v, 0.01):.3f}mbit"


class Enforcer:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.current: dict | None = None

    # ---------- classification marks ----------
    def install_nft(self) -> None:
        run(["nft", "delete", "table", "inet", "pathqos"], ns=NS_ROUTER, check=False, quiet=True)
        run(["nft", "-f", "-"], ns=NS_ROUTER, stdin=NFT_RULESET)

    def set_flow_mark(self, key: tuple, mark: int) -> bool:
        """Write the class mark into the flow's conntrack entry (works for IPv4 and IPv6)."""
        proto, home, hp, remote, rp = key
        fam = ["-f", "ipv6"] if ":" in home else []
        ok = False
        for s, sp, d, dp in ((home, hp, remote, rp), (remote, rp, home, hp)):
            p = run(["conntrack", "-U", *fam, "-p", proto, "-s", s, "-d", d, "--sport", str(sp),
                     "--dport", str(dp), "-m", str(mark)], ns=NS_ROUTER, check=False, quiet=True)
            if p.returncode == 0 and "0 flow entries" not in p.stderr:
                ok = True
        return ok

    # ---------- apply ----------
    def apply(self, plan: dict, force: bool = False) -> list[list[str]]:
        """Apply a plan. Rate-only HTB/CAKE changes use `change`; structural changes rebuild."""
        mode = plan["mode"]
        same_mode = self.current is not None and self.current["mode"] == mode and not force
        cmds: list[list[str]] = []
        if mode == "fifo":
            for dev in DEVS.values():
                cmds.append(["qdisc", "del", "dev", dev, "root"])
                _tc(*cmds[-1], check=False)
        elif mode == "cake":
            for d, dev in DEVS.items():
                rate = plan["rate_dl"] if d == "dl" else plan["rate_ul"]
                verb = "change" if same_mode else "replace"
                cmds.append(["qdisc", verb, "dev", dev, "root", "cake", "bandwidth", _mbit(rate),
                             "diffserv4", "triple-isolate"])
                _tc(*cmds[-1])
        elif mode == "htb":
            for d, dev in DEVS.items():
                cmds += self._apply_htb(dev, plan["classes"][d], plan["rate_dl" if d == "dl" else "rate_ul"],
                                        rebuild=not same_mode)
        else:
            raise ValueError(f"unsupported mode {mode}")
        self.current = json.loads(json.dumps(plan))
        return cmds

    def _apply_htb(self, dev: str, classes: dict, R: float, rebuild: bool) -> list[list[str]]:
        cmds = []
        verb = "replace" if rebuild else "change"
        if rebuild:
            # HTB's root cannot be `replace`d in place when one already exists, so rebuild from scratch.
            _tc("qdisc", "del", "dev", dev, "root", check=False)
            cmds.append(["qdisc", "add", "dev", dev, "root", "handle", "1:", "htb", "default", "30"])
        cmds.append(["class", verb, "dev", dev, "parent", "1:", "classid", "1:1", "htb", "rate", _mbit(R),
                     "ceil", _mbit(R), "quantum", "3028"])
        for name, c in classes.items():
            cmds.append(["class", verb, "dev", dev, "parent", "1:1", "classid", c["classid"], "htb",
                         "rate", _mbit(c["rate_mbps"]), "ceil", _mbit(c["ceil_mbps"]), "prio", str(c["prio"]),
                         "quantum", "3028"])
        if rebuild:
            for name, c in classes.items():
                minor = c["classid"].split(":")[1]
                cmds.append(["qdisc", "replace", "dev", dev, "parent", c["classid"], "handle", f"{minor}:",
                             "fq_codel", "quantum", "300"])
            for mark, cid in MARK_TO_HTB.items():
                cmds.append(["filter", "replace", "dev", dev, "parent", "1:", "protocol", "all", "prio", "1",
                             "handle", str(mark), "fw", "classid", cid])
        for c in cmds:
            _tc(*c)
        return cmds

    # ---------- snapshot / read-back / restore ----------
    def snapshot(self) -> dict:
        state = {}
        for d, dev in DEVS.items():
            state[d] = {
                "qdisc": json.loads(_tc("-j", "qdisc", "show", "dev", dev).stdout or "[]"),
                "class": parse_htb_classes(_tc("class", "show", "dev", dev).stdout),
                "filter": _tc("filter", "show", "dev", dev).stdout.strip().splitlines(),
            }
        nft = run(["nft", "-j", "list", "table", "inet", "pathqos"], ns=NS_ROUTER, check=False, quiet=True)
        state["nft"] = json.loads(nft.stdout) if nft.returncode == 0 and nft.stdout else None
        blob = json.dumps(state, sort_keys=True).encode()
        return {"t": time.time(), "plan": json.loads(json.dumps(self.current)) if self.current else None,
                "hash": hashlib.sha256(blob).hexdigest()[:16], "kernel": state}

    def readback(self, plan: dict) -> tuple[bool, list[str]]:
        """Compare the kernel's state with the plan. Returns (ok, list of mismatches)."""
        problems = []
        for d, dev in DEVS.items():
            q = json.loads(_tc("-j", "qdisc", "show", "dev", dev).stdout or "[]")
            root = next((x for x in q if x.get("root")), None)
            want_rate = plan["rate_dl"] if d == "dl" else plan["rate_ul"]
            if plan["mode"] == "fifo":
                if root and root.get("kind") not in ("noqueue", "pfifo_fast", "pfifo"):
                    problems.append(f"{dev}: expected no shaper, found {root.get('kind')}")
            elif plan["mode"] == "cake":
                if not root or root.get("kind") != "cake":
                    problems.append(f"{dev}: expected cake root")
                else:
                    got = root["options"]["bandwidth"] * 8 / 1e6
                    if abs(got - want_rate) > max(0.02 * want_rate, 0.05):
                        problems.append(f"{dev}: cake bandwidth {got:.2f} != {want_rate:.2f} Mbps")
            else:
                if not root or root.get("kind") != "htb":
                    problems.append(f"{dev}: expected htb root")
                    continue
                classes = parse_htb_classes(_tc("class", "show", "dev", dev).stdout)
                checks = [("1:1", want_rate)] + [(c["classid"], c["rate_mbps"]) for c in plan["classes"][d].values()]
                for cid, want in checks:
                    c = classes.get(cid)
                    if not c:
                        problems.append(f"{dev}: class {cid} missing")
                        continue
                    got = c["rate_mbps"]
                    if abs(got - want) > max(0.02 * want, 0.05):
                        problems.append(f"{dev}: class {cid} rate {got:.3f} != {want:.3f} Mbps")
        return (not problems), problems

    def restore(self, snap: dict) -> tuple[bool, list[str]]:
        plan = snap.get("plan")
        if not plan:
            raise RuntimeError("snapshot has no plan to restore")
        self.apply(plan, force=True)
        return self.readback(plan)

    def safe_plan(self) -> dict:
        from .policy import build_plan
        return build_plan("htb", self.cfg.safe_rate_mbps, min(self.cfg.safe_rate_mbps, self.cfg.ul_shape_mbps), self.cfg)

    def stats(self) -> dict:
        """Live counters for the dashboard: per-class bytes, backlog and drops."""
        out = {}
        for d, dev in DEVS.items():
            try:
                q = json.loads(_tc("-s", "-j", "qdisc", "show", "dev", dev, check=False).stdout or "[]")
                c = parse_htb_classes(_tc("-s", "class", "show", "dev", dev, check=False).stdout)
            except (CommandError, json.JSONDecodeError):
                q, c = [], {}
            root = next((x for x in q if x.get("root")), {})
            out[d] = {
                "kind": root.get("kind", "noqueue"),
                "bytes": root.get("bytes", 0), "packets": root.get("packets", 0),
                "drops": root.get("drops", 0), "backlog": sum(x.get("backlog", 0) for x in q),
                "overlimits": root.get("overlimits", 0),
                "classes": c,
            }
        return out
