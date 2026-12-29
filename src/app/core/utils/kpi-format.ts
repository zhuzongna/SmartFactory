/** Shared KPI display helpers used by the dashboard. */

/** Colour state of a rate KPI: idle (no data), success, warning, danger. */
export type KpiState = 'idle' | 'success' | 'warning' | 'danger';

/**
 * Site-specific colour gates for the FPY / YIELD numbers and the card-header
 * background.
 *
 * Passed in rather than hard-coded so a site can move the bands from
 * `plant.config.ts` without touching display logic.
 */
export interface KpiThresholds {
  /** At or above: success. */
  green: number;
  /** At or above (and below green): warning; below: danger. */
  red: number;
}

/**
 * < 50 then show red, less than 90 then show orange, 90 or more than 90 then show green.
 */
export const DEFAULT_KPI_THRESHOLDS: KpiThresholds = { green: 90, red: 50 };

/**
 * State of a rate KPI (FIRST_PASS_YIELD / YIELD) — the one colour rule the
 * card wall uses for both the numbers and the card-header background.
 *
 * "No data" is decided by `total`, not by the value being zero: a zero-yield
 * shift is still real production (500 units produced with 0 good ones gives
 * FPY = 0) and must render RED, not "no data". Only when nothing was produced
 * at all — or the value never arrived — is the metric idle. This is also why
 * the legacy "0 -> black" shortcut is not used: it hid genuine zero-yield runs.
 *
 * @param total units produced in the window (QUANTITY_TOTAL)
 * @param valuePct FIRST_PASS_YIELD or YIELD, in percent
 * @param thresholds site gates; defaults to the unified 50 / 90 bands
 */
export function kpiState(
  total: number | null,
  valuePct: number | null,
  thresholds: KpiThresholds = DEFAULT_KPI_THRESHOLDS
): KpiState {
  if (total === null || !Number.isFinite(total) || total <= 0) {
    return 'idle';
  }
  if (valuePct === null || !Number.isFinite(valuePct)) {
    return 'idle';
  }
  if (valuePct >= thresholds.green) {
    return 'success';
  }
  if (valuePct >= thresholds.red) {
    return 'warning';
  }
  return 'danger';
}

/**
 * Pinned to en-US on purpose: shop-floor terminals run mixed OS languages and
 * `toLocaleString()` would print "1,190" on one PC and "1.190" on another.
 */
const integerFormatter = new Intl.NumberFormat('en-US');

/** 1190 -> "1,190"; missing or non-finite values -> "—". */
export function formatInteger(value: number | null): string {
  return value !== null && Number.isFinite(value) ? integerFormatter.format(Math.round(value)) : '—';
}

/**
 * "2026-10-20 10:18" — fixed 24h format.
 *
 * Deliberately NOT locale-dependent: shop-floor terminals run different OS
 * languages, and `toLocaleString()` gives "10/20/2026, 10:18:00 AM" on en-US
 * and something else on zh-CN. A dashboard that prints the same window in two
 * different formats depending on which PC you look at is a bug magnet.
 */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "10:18:12" — fixed 24h clock, same reasoning as formatDateTime. */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
