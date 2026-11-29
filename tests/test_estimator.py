from pathqos.config import Config
from pathqos.controller.estimator import Estimator


def feed(est, delays, load=0.9, t0=1000.0, dt=0.05, achieved=None):
    t = t0
    for d in delays:
        est.update(d, load, now=t, achieved_mbps=achieved)
        t += dt
    return t


def test_backs_off_only_after_confirmed_samples():
    c = Config()
    e = Estimator(c, estimate_mbps=100)
    feed(e, [10] * 40)
    start = e.estimate_mbps
    t = feed(e, [10 + c.delay_thresh_ms + 5] * (c.confirm_samples - 1), t0=1010)
    assert e.estimate_mbps == start
    feed(e, [10 + c.delay_thresh_ms + 5], t0=t)
    assert e.estimate_mbps < start


def test_uses_delivered_rate_when_queue_builds():
    c = Config()
    e = Estimator(c, estimate_mbps=100)
    feed(e, [10] * 40)
    feed(e, [200] * c.confirm_samples, t0=1010, achieved=20.0)
    assert abs(e.estimate_mbps - 19.0) < 0.01
    assert e.shaper_mbps < 20


def test_probes_up_with_low_delay_and_high_load():
    c = Config()
    e = Estimator(c, estimate_mbps=20)
    feed(e, [10] * 400, load=0.95, dt=0.05)   # 20 s
    assert e.estimate_mbps > 40


def test_no_increase_when_idle():
    c = Config()
    e = Estimator(c, estimate_mbps=20)
    feed(e, [10] * 400, load=0.1)
    assert e.estimate_mbps == 20


def test_bounds_are_respected():
    c = Config()
    e = Estimator(c, estimate_mbps=c.min_rate_mbps)
    feed(e, [500] * 200, achieved=0.5)
    assert e.shaper_mbps >= c.min_rate_mbps
    e2 = Estimator(c, estimate_mbps=c.max_rate_mbps)
    feed(e2, [10] * 2000, load=1.0)
    assert e2.shaper_mbps <= c.max_rate_mbps


def test_single_noisy_sample_does_not_trigger():
    c = Config()
    e = Estimator(c, estimate_mbps=100)
    feed(e, [10] * 20 + [300] + [10] * 20)
    assert e.estimate_mbps >= 100
