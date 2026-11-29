import pytest

from pathqos.config import Config
from pathqos.controller.policy import IntentManager, build_plan, validate_plan
from pathqos.eval import metrics as M


def cfg():
    return Config()


def test_lease_admitted_and_expires():
    im = IntentManager(cfg())
    it = im.request("laptop", "work-call", 1, shaper_mbps=90, now=1000)
    assert it.state == "active" and it.decision == "admitted" and it.reserved_mbps == 4.0
    assert im.tick(now=1030) == []
    expired = im.tick(now=1061)
    assert [e.id for e in expired] == [it.id] and it.state == "expired"


def test_admission_rejects_unknown_device_goal_and_ttl():
    im = IntentManager(cfg())
    assert im.request("toaster", "work-call", 10, 90).state == "rejected"
    assert im.request("laptop", "teleport", 10, 90).state == "rejected"
    assert im.request("laptop", "work-call", 10_000, 90).state == "rejected"


def test_priority_budget_downgrades_then_rejects():
    c = cfg()
    im = IntentManager(c)
    # 10 Mbps shaper -> 6 Mbps priority budget; each call wants 4
    a = im.request("laptop", "work-call", 10, 10, now=1)
    b = im.request("desktop", "work-call", 10, 10, now=2)
    d = im.request("tv-1", "work-call", 10, 10, now=3)
    assert a.decision == "admitted"
    assert b.decision == "downgraded" and b.reserved_mbps == pytest.approx(2.0)
    assert d.state == "rejected" and "budget" in d.reason


def test_lease_count_limit():
    c = cfg()
    im = IntentManager(c)
    for dev in ["laptop", "tv-1", "tv-2", "tv-3"]:
        assert im.request(dev, "gaming", 5, 200).state == "active"
    assert "at most" in im.request("console", "gaming", 5, 200).reason


def test_extend_respects_max_ttl():
    c = cfg()
    im = IntentManager(c)
    it = im.request("laptop", "work-call", 60, 90, now=0)
    im.extend(it.id, 30, now=10)
    assert it.ttl_min == 90
    with pytest.raises(ValueError):
        im.extend(it.id, c.max_ttl_min, now=20)


def test_plan_keeps_bulk_floor_and_sums_to_rate():
    c = cfg()
    im = IntentManager(c)
    im.request("laptop", "work-call", 10, 20)
    plan = build_plan("htb", 20, 9, c, im.active())
    assert validate_plan(plan, c) == []
    dl = plan["classes"]["dl"]
    assert dl["bulk"]["rate_mbps"] >= c.bulk_floor_pct * 20 - 1e-9
    assert sum(x["rate_mbps"] for x in dl.values()) <= 20 + 1e-6
    assert dl["interactive"]["rate_mbps"] >= 4.0
    assert all(x["ceil_mbps"] == 20 for x in dl.values())


def test_shield_rejects_out_of_bounds_and_broken_plans():
    c = cfg()
    assert validate_plan(build_plan("htb", c.max_rate_mbps * 10, 9, c), c)
    assert validate_plan({"mode": "teleport"}, c)
    p = build_plan("htb", 50, 9, c)
    p["classes"]["dl"]["bulk"]["rate_mbps"] = 0.1
    assert any("floor" in e for e in validate_plan(p, c))


def test_settings_validation():
    c = cfg()
    with pytest.raises(ValueError):
        c.update({"min_rate_mbps": 500})
    with pytest.raises(ValueError):
        c.update({"nonexistent": 1})


def test_jain_indexes():
    assert M.jain([10, 10, 10]) == pytest.approx(1.0)
    assert M.jain([3, 90]) == pytest.approx((93 ** 2) / (2 * (9 + 8100)))
    # A 3 Mbps call fully served next to a download is fair once normalised by demand
    assert M.demand_normalised_jain({"call": 3, "bulk": 90}, {"call": 3, "bulk": 1000}, 93) == pytest.approx(1.0)


def test_e_model_monotonic():
    assert M.e_model_mos(10, 0) > M.e_model_mos(150, 0) > M.e_model_mos(400, 0)
    assert M.e_model_mos(10, 0) > M.e_model_mos(10, 0.05)
    assert 1.0 <= M.e_model_mos(1000, 0.5) <= 4.5


def test_late_fraction_counts_gaps_as_lost():
    import numpy as np
    t = np.array([0.0, 0.1, 0.2, 0.4])
    d = np.array([10, 150, 10, 10])
    seq = np.array([0, 1, 2, 4])  # seq 3 lost
    assert M.late_fraction(t, d, seq, 100, 0, 1) == pytest.approx(2 / 5)
