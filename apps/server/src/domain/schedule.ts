import type { ChannelSchedule, WorkspaceSettings } from '@ahub/shared';
import { DateTime } from 'luxon';

function parseHHmm(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = parseInt(hStr ?? '0', 10);
  const m = parseInt(mStr ?? '0', 10);
  return h * 60 + m;
}

export function inQuietHours(
  quietHours: WorkspaceSettings['quietHours'],
  now: Date,
  timezone: string,
): boolean {
  const dt = DateTime.fromJSDate(now, { zone: timezone });
  if (!dt.isValid) return false;

  const currentMinutes = dt.hour * 60 + dt.minute;
  const startMinutes = parseHHmm(quietHours.start);
  const endMinutes = parseHHmm(quietHours.end);

  if (startMinutes === endMinutes) return false;
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  // Atravessa a meia-noite (ex: 23:00 -> 08:00)
  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

export function isWindowOpen(
  schedule: Pick<ChannelSchedule, 'windows'>,
  now: Date,
  timezone: string,
): boolean {
  if (!schedule.windows || schedule.windows.length === 0) return false;

  const dt = DateTime.fromJSDate(now, { zone: timezone });
  if (!dt.isValid) return false;

  // Luxon weekday: 1 (Mon) .. 7 (Sun). Convertido para 0 (Sun) .. 6 (Sat)
  const day = dt.weekday % 7;
  const prevDay = (day + 6) % 7;
  const currentMinutes = dt.hour * 60 + dt.minute;

  for (const w of schedule.windows) {
    const startMinutes = parseHHmm(w.start);
    const endMinutes = parseHHmm(w.end);

    if (startMinutes === endMinutes) continue;

    if (startMinutes < endMinutes) {
      if (w.days.includes(day) && currentMinutes >= startMinutes && currentMinutes < endMinutes) {
        return true;
      }
    } else {
      // Janela atravessando a meia-noite
      if (
        (w.days.includes(day) && currentMinutes >= startMinutes) ||
        (w.days.includes(prevDay) && currentMinutes < endMinutes)
      ) {
        return true;
      }
    }
  }

  return false;
}

export function computeDeterministicJitter(seedStr: string, maxJitterMinutes: number): number {
  if (maxJitterMinutes <= 0) return 0;
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) / 0xffffffff;
  return Math.round(normalized * maxJitterMinutes);
}

export function nextSlotDue(
  lastSentAt: Date | null,
  schedule: Pick<ChannelSchedule, 'minIntervalMinutes' | 'jitterMinutes'>,
  now: Date,
  jitterMinutesOverride?: number,
): boolean {
  if (!lastSentAt) return true;
  const elapsedMs = now.getTime() - lastSentAt.getTime();
  const jitter = Math.max(0, jitterMinutesOverride ?? 0);
  const requiredMs = (schedule.minIntervalMinutes + jitter) * 60_000;
  return elapsedMs >= requiredMs;
}

export function getDayStartInTimezone(now: Date, timezone: string): Date {
  const dt = DateTime.fromJSDate(now, { zone: timezone });
  return dt.startOf('day').toJSDate();
}
