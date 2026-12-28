/**
 * Time windows for the KPI Dashboard.
 *
 * Ported from `dashboardCode/itacChinaDashboard-api.js`
 * (getLastCompletedShiftRange / getLastWeekRange), rewritten as pure functions:
 * they take `nowMs` instead of reading the clock internally, so they can be
 * tested and reasoned about without freezing time.
 *
 * Production calendar assumed here (hard-coded in the legacy dashboard too):
 *   - 3 shifts per day: 06:00-14:00, 14:00-22:00, 22:00-06:00
 *   - shifts only START Monday-Friday
 *   - the production week is Monday 00:00 -> Saturday 06:00
 */

import { formatDateTime } from './kpi-format';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const SHIFT_START_HOURS = [6, 14, 22];
const SHIFT_DURATION_MS = 8 * HOUR_MS;
const SHIFT_LOOKBACK_DAYS = 10;

/** How the dashboard chooses its window. */
export type KpiViewMode = 'lastHour' | 'last8h' | 'lastShift' | 'lastWeek';

export interface KpiWindow {
  from: number;
  to: number;
  /** Human-readable range, e.g. "2026-10-19 08:45 – 09:45". */
  label: string;
}

/**
 * Most recently COMPLETED shift.
 *
 * "Completed", not "current", on purpose: while a shift is running the KPI
 * numbers are still climbing, so the big card would show a yield that silently
 * drifts upward. The legacy 0530 dashboard made the same call.
 *
 * Walk back up to 10 days (covers a long weekend), cross that with the three
 * start hours, drop anything starting on a Saturday/Sunday, keep only shifts
 * that already ended, then take the one that ended latest.
 *
 * @returns null when no candidate exists (only possible with a broken clock or
 *          a calendar change) — callers must surface that instead of sending
 *          `fromDate: NaN` to iTAC.
 */
export function getLastCompletedShiftRange(nowMs: number): { start: Date; end: Date } | null {
  const now = new Date(nowMs);
  const candidates: { start: Date; end: Date }[] = [];

  for (let daysBack = 0; daysBack <= SHIFT_LOOKBACK_DAYS; daysBack++) {
    for (const hour of SHIFT_START_HOURS) {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - daysBack);
      start.setHours(hour, 0, 0, 0);

      // Sunday = 0, Saturday = 6: no shift begins on a weekend.
      const weekday = start.getDay();
      if (weekday === 0 || weekday === 6) {
        continue;
      }

      const end = new Date(start.getTime() + SHIFT_DURATION_MS);
      if (end.getTime() <= now.getTime()) {
        candidates.push({ start, end });
      }
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.end.getTime() - a.end.getTime());
  return candidates[0];
}

/**
 * Last completed production week: Monday 00:00 -> Saturday 06:00.
 *
 * The legacy implementation walked back from "today minus weekday minus 6",
 * which is off by one week every Saturday: on Saturday 2026-10-17 at 10:00,
 * with the week Mon 12 -> Sat 17 06:00 already finished, it returned
 * Mon 05 -> Sat 10. Anyone checking the dashboard on a Saturday morning — the
 * exact moment the week closes — saw the week before last.
 *
 * This version anchors on the boundary instead: find the most recent Saturday
 * 06:00 that is already in the past, then subtract 5 days 6 hours to land on
 * Monday 00:00. Same result as legacy Monday-Friday and Sunday, correct on
 * Saturday.
 */
export function getLastWeekRange(nowMs: number): { from: number; to: number } {
  const now = new Date(nowMs);

  // Days elapsed since the most recent Saturday (Sat = 0, Sun = 1, ... Fri = 6).
  const daysSinceSaturday = (now.getDay() + 1) % 7;

  const end = new Date(now);
  end.setHours(6, 0, 0, 0);
  end.setDate(end.getDate() - daysSinceSaturday);

  // Before 06:00 on Saturday the current week has not closed yet.
  if (end.getTime() > now.getTime()) {
    end.setDate(end.getDate() - 7);
  }

  return {
    from: end.getTime() - (5 * DAY_MS + 6 * HOUR_MS),
    to: end.getTime()
  };
}

function label(from: number, to: number): string {
  const start = new Date(from);
  const end = new Date(to);
  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();

  // Same-day windows print the date once ("2026-11-10 12:48 – 13:48"); a range
  // crossing midnight keeps both dates so it cannot be misread as two hours.
  return sameDay
    ? `${formatDateTime(from)} – ${formatDateTime(to).slice(11)}`
    : `${formatDateTime(from)} – ${formatDateTime(to)}`;
}

/**
 * Resolves the selected radio into a concrete [from, to] pair plus a label.
 *
 * The legacy code sent `toDate: -1` for "last hour" as a magic sentinel meaning
 * "up to now". We send a real timestamp instead: it is the same window, but the
 * request body is self-describing and the label can show the exact range.
 */
export function resolveKpiWindow(mode: KpiViewMode, nowMs: number = Date.now()): KpiWindow {
  if (mode === 'lastShift') {
    const shift = getLastCompletedShiftRange(nowMs);

    if (!shift) {
      throw new Error('Could not determine the last completed shift.');
    }

    return {
      from: shift.start.getTime(),
      to: shift.end.getTime(),
      label: label(shift.start.getTime(), shift.end.getTime())
    };
  }

  if (mode === 'lastWeek') {
    const range = getLastWeekRange(nowMs);
    return { ...range, label: label(range.from, range.to) };
  }

  // Rolling windows ending "now": same shape as each other, only the width
  // differs. `last8h` is the shift-length glance at LIVE numbers — it overlaps
  // the in-progress shift, which `lastShift` deliberately excludes.
  const widthMs = mode === 'last8h' ? 8 * HOUR_MS : HOUR_MS;

  return {
    from: nowMs - widthMs,
    to: nowMs,
    label: label(nowMs - widthMs, nowMs)
  };
}
