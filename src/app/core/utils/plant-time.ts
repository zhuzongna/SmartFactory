const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** UTC fields hold the plant's calendar values for arithmetic, not a real instant. */
export function plantCalendarDate(ms: number, timeZone: string): Date {
  const parts = formatterFor(timeZone).formatToParts(ms);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(item => item.type === type)?.value);
  return new Date(Date.UTC(
    part('year'), part('month') - 1, part('day'),
    part('hour'), part('minute'), part('second'), new Date(ms).getUTCMilliseconds()
  ));
}

/** Resolve each local boundary independently, using the offset on that date. */
export function plantTimestamp(calendarDate: Date, timeZone: string): number {
  const local = calendarDate.getTime();
  let instant = local;
  for (let attempt = 0; attempt < 3; attempt++) {
    const difference = local - plantCalendarDate(instant, timeZone).getTime();
    if (difference === 0) return instant;
    instant += difference;
  }
  throw new Error('Invalid production time in ' + timeZone);
}

export function formatPlantClock(ms: number, timeZone: string): string {
  return plantCalendarDate(ms, timeZone).toISOString().slice(11, 19);
}
