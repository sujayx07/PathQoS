export const ARMS = ['fifo', 'static-cake', 'adaptive-cake', 'rules', 'pathqos'] as const;

export const ARM_INFO: Record<string, { name: string; short: string; color: string }> = {
  fifo: { name: 'FIFO', short: 'No shaping. The queue builds up in the modem.', color: '#8e8e93' },
  'static-cake': { name: 'Static CAKE', short: 'CAKE at a fixed 95 % of the line rate.', color: '#a2845e' },
  'adaptive-cake': { name: 'Adaptive CAKE', short: 'CAKE whose rate follows measured capacity.', color: '#30b0c7' },
  rules: { name: 'Rules', short: 'Adaptive rate, HTB classes, port rules, leases.', color: '#ff9f0a' },
  pathqos: { name: 'PathQoS', short: 'Adaptive rate, HTB classes, ML classifier, leases.', color: '#0071e3' },
};

export const armName = (a?: string | null) => (a ? ARM_INFO[a]?.name ?? a : '—');

export const SCENARIO_INFO: Record<string, { short: string; story: string }> = {
  s1_iso_call: { short: 'Download + call', story: 'A large download starts while a video call is running. Does the call stay clear?' },
  s2_wan_drop: { short: 'Line drop', story: 'Mid-call, the line falls from 100 to 20 Mbps for 25 s and then comes back. How fast does each mode adapt?' },
  s3_tv_gaming: { short: 'TVs + gaming', story: 'Three TVs stream and a console plays online over a 50 Mbps line, with a download in the background.' },
};

/** better: which direction wins. */
export const METRIC_INFO: Record<string, { label: string; unit: string; better: 'low' | 'high'; hint?: string }> = {
  call_p95_ms: { label: 'Call delay (p95)', unit: 'ms', better: 'low', hint: 'One-way delay 95 % of call packets stay under.' },
  call_late_transient_pct: { label: 'Late call packets, first 30 s', unit: '%', better: 'low' },
  call_late_steady_pct: { label: 'Late call packets, after 30 s', unit: '%', better: 'low' },
  bulk_pct_of_link: { label: 'Download speed kept', unit: '% of link', better: 'high' },
  voice_mos: { label: 'Voice quality (MOS)', unit: '/ 5', better: 'high', hint: 'E-model estimate. 4+ is good, under 3 is poor.' },
  drop_peak_ms: { label: 'Worst call delay during the drop', unit: 'ms', better: 'low' },
  drop_late_pct: { label: 'Late call packets during the drop', unit: '%', better: 'low' },
  recovery_s: { label: 'Time to recover', unit: 's', better: 'low' },
  bulk_mbps: { label: 'Download throughput', unit: 'Mbps', better: 'high' },
  rate_changes_per_min: { label: 'Shaper rate changes', unit: '/ min', better: 'low' },
  est_error_pct: { label: 'Capacity estimate error', unit: '%', better: 'low' },
  game_rtt_p95_ms: { label: 'Gaming round trip (p95)', unit: 'ms', better: 'low' },
  game_late_pct: { label: 'Late game packets', unit: '%', better: 'low' },
  tv_min_mbps: { label: 'Slowest TV stream', unit: 'Mbps', better: 'high' },
  jain_tvs: { label: 'Fairness between TVs', unit: 'Jain index', better: 'high', hint: '1.0 means the three TVs got identical rates.' },
  jain_demand_norm: { label: 'Fairness vs demand', unit: 'Jain index', better: 'high' },
  controller_cpu_pct: { label: 'Controller CPU', unit: '%', better: 'low' },
  live_class_accuracy_pct: { label: 'Live classification accuracy', unit: '%', better: 'high' },
};

/** Headline metric per scenario: the one number a first-time reader should look at. */
export const HEADLINE: Record<string, string[]> = {
  s1_iso_call: ['call_p95_ms', 'voice_mos', 'bulk_pct_of_link'],
  s2_wan_drop: ['drop_peak_ms', 'recovery_s', 'bulk_mbps'],
  s3_tv_gaming: ['game_rtt_p95_ms', 'tv_min_mbps', 'jain_tvs'],
};

export const CLASS_COLORS: Record<string, string> = {
  call: '#0a84ff', gaming: '#ff375f', streaming: '#30b0c7', bulk: '#a2845e', unknown: '#aeaeb2',
  interactive: '#0a84ff', besteffort: '#aeaeb2',
};

export const SETTING_INFO: Record<string, { label: string; unit?: string }> = {
  link_dl_mbps: { label: 'Download line rate', unit: 'Mbps' },
  link_ul_mbps: { label: 'Upload line rate', unit: 'Mbps' },
  modem_buffer_bytes: { label: 'Modem buffer', unit: 'bytes' },
  base_delay_ms: { label: 'Base path delay', unit: 'ms' },
  min_rate_mbps: { label: 'Lowest shaper rate', unit: 'Mbps' },
  max_rate_mbps: { label: 'Highest shaper rate', unit: 'Mbps' },
  shape_pct: { label: 'Shape to share of line', unit: '0–1' },
  static_rate_mbps: { label: 'Static shaper rate', unit: 'Mbps' },
  ul_shape_mbps: { label: 'Upload shaper rate', unit: 'Mbps' },
  safe_rate_mbps: { label: 'Safe fallback rate', unit: 'Mbps' },
  probe_interval_ms: { label: 'Probe interval', unit: 'ms' },
  delay_thresh_ms: { label: 'Congestion delay threshold', unit: 'ms' },
  confirm_samples: { label: 'Samples to confirm', unit: 'count' },
  dec_factor: { label: 'Decrease factor', unit: '×' },
  inc_factor: { label: 'Increase factor', unit: '×' },
  inc_interval_ms: { label: 'Increase interval', unit: 'ms' },
  load_for_increase: { label: 'Load needed to increase', unit: '0–1' },
  cooldown_ms: { label: 'Cooldown', unit: 'ms' },
  hold_after_decrease_ms: { label: 'Hold after decrease', unit: 'ms' },
  tau: { label: 'Confidence threshold τ', unit: '0–1' },
  classify_window_s: { label: 'Classification window', unit: 's' },
  onset_mbps: { label: 'Bulk onset rate', unit: 'Mbps' },
  max_reserved_pct: { label: 'Max reserved share', unit: '0–1' },
  bulk_floor_pct: { label: 'Bulk floor share', unit: '0–1' },
  max_ttl_min: { label: 'Longest lease', unit: 'min' },
  max_leases: { label: 'Max active leases', unit: 'count' },
  call_reserve_mbps: { label: 'Reserved for calls', unit: 'Mbps' },
  gaming_reserve_mbps: { label: 'Reserved for gaming', unit: 'Mbps' },
  verify_window_s: { label: 'Verification window', unit: 's' },
  noise_band_ms: { label: 'Noise band', unit: 'ms' },
  watchdog_timeout_s: { label: 'Watchdog timeout', unit: 's' },
  heartbeat_interval_s: { label: 'Heartbeat interval', unit: 's' },
};

/** Rounds by magnitude so tables never show 168.404 next to 0.01. */
export function smart(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
}
