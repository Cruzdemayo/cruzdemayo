const PERU_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Current Peru wall-clock time encoded as a UTC Date (UTC-5, no DST). */
export function peruNow(): Date {
  return new Date(Date.now() - PERU_OFFSET_MS);
}

/** Format "YYYY-MM-DD HH:mm:ss" for a wall-clock Date. */
export function formatWall(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Format "YYYYMMDD" for a wall-clock Date. */
export function compactDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Parse "YYYY-MM-DD HH:mm:ss" (Peru wall clock) into a Date, or null. */
export function parseWall(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) return null;
  const d = new Date(raw.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Peru date "YYYY-MM-DD" for a real instant. */
export function peruDateOf(instant: Date): string {
  return new Date(instant.getTime() - PERU_OFFSET_MS).toISOString().slice(0, 10);
}

/** Peru "YYYYMMDD-HHmm" for a real instant. */
export function peruStampOf(instant: Date): string {
  const p = new Date(instant.getTime() - PERU_OFFSET_MS).toISOString();
  return `${p.slice(0, 10).replace(/-/g, '')}-${p.slice(11, 16).replace(':', '')}`;
}

/** Build a real instant from a Peru date "YYYY-MM-DD" and time "HH:mm". */
export function peruInstant(date: string, time: string): Date {
  return new Date(`${date}T${time.length === 5 ? time + ':00' : time}-05:00`);
}
