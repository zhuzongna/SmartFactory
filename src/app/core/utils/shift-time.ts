import { plantCalendarDate, plantTimestamp } from './plant-time';

const HOUR_MS = 60 * 60 * 1000;
const SHIFT_START_HOURS = [6, 14, 22];

export type KpiViewMode = 'lastHour' | 'last8h' | 'lastShift' | 'lastWeek';

export interface KpiWindow {
  from: number;
  to: number;
  /** Human-readable range, e.g. "2026-10-19 08:45 – 09:45". */
  label: string;
}

/** Shifts start Monday to Friday. The Friday night shift ends Saturday at 06:00. */
export function getLastCompletedShiftRange(nowMs: number, timeZone: string): { start: Date; end: Date } {
  const now = plantCalendarDate(nowMs, timeZone);
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);

  // The latest completed shift can start up to three days earlier (Monday morning).
  for (let daysBack = 0; daysBack <= 3; daysBack++) {
    const date = new Date(day);
    date.setUTCDate(day.getUTCDate() - daysBack);
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;

    for (const hour of [...SHIFT_START_HOURS].reverse()) {
      const start = new Date(date);
      start.setUTCHours(hour);
      const end = new Date(date);
      end.setUTCHours(hour + 8);
      if (end > now) continue;
      return {
        start: new Date(plantTimestamp(start, timeZone)),
        end: new Date(plantTimestamp(end, timeZone))
      };
    }
  }
  throw new Error('Could not determine the last completed shift.');
}

/** Last completed production week, Monday 00:00 through Saturday 06:00 at the plant. */
export function getLastWeekRange(nowMs: number, timeZone: string): { from: number; to: number } {
  const now = plantCalendarDate(nowMs, timeZone);
  const end = new Date(now);
  end.setUTCHours(6, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() - (now.getUTCDay() + 1) % 7);
  if (end > now) end.setUTCDate(end.getUTCDate() - 7);

  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 5);
  start.setUTCHours(0);
  return { from: plantTimestamp(start, timeZone), to: plantTimestamp(end, timeZone) };
}

function offsetLabel(minutes: number): string {
  const hours = Math.floor(Math.abs(minutes) / 60);
  const remainder = Math.abs(minutes) % 60;
  const sign = minutes < 0 ? '-' : '+';
  return 'UTC' + sign + hours + ':' + String(remainder).padStart(2, '0');
}

function label(from: number, to: number, timeZone: string): string {
  const localStart = plantCalendarDate(from, timeZone);
  const localEnd = plantCalendarDate(to, timeZone);
  const start = localStart.toISOString().slice(0, 16).replace('T', ' ');
  const end = localEnd.toISOString().slice(0, 16).replace('T', ' ');
  const startOffset = (localStart.getTime() - from) / 60000;
  const endOffset = (localEnd.getTime() - to) / 60000;
  // During the autumn clock change the same wall time can occur twice.
  if (startOffset !== endOffset) {
    return start + ' (' + offsetLabel(startOffset) + ') – ' + end + ' (' + offsetLabel(endOffset) + ')';
  }
  const sameDay = start.slice(0, 10) === end.slice(0, 10);
  return start + ' – ' + (sameDay ? end.slice(11) : end);
}

/** Rolling windows use elapsed time, even across a daylight saving transition. */
export function resolveKpiWindow(mode: KpiViewMode, timeZone: string, nowMs = Date.now()): KpiWindow {
  let from: number;
  let to: number;
  if (mode === 'lastShift') {
    const shift = getLastCompletedShiftRange(nowMs, timeZone);
    from = shift.start.getTime();
    to = shift.end.getTime();
  } else if (mode === 'lastWeek') {
    ({ from, to } = getLastWeekRange(nowMs, timeZone));
  } else {
    to = nowMs;
    from = nowMs - (mode === 'last8h' ? 8 : 1) * HOUR_MS;
  }
  return { from, to, label: label(from, to, timeZone) };
}
