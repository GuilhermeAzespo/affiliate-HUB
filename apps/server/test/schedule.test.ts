import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import {
  inQuietHours,
  isWindowOpen,
  nextSlotDue,
} from '../src/domain/schedule.js';

describe('schedule (timezone & janelas)', () => {
  const tz = 'America/Sao_Paulo';

  it('avalia quiet hours atravessando a meia-noite (23:00 -> 08:00)', () => {
    const quiet = { start: '23:00', end: '08:00' };

    const at2330 = DateTime.fromObject({ year: 2026, month: 5, day: 10, hour: 23, minute: 30 }, { zone: tz }).toJSDate();
    const at0300 = DateTime.fromObject({ year: 2026, month: 5, day: 11, hour: 3, minute: 0 }, { zone: tz }).toJSDate();
    const at0800 = DateTime.fromObject({ year: 2026, month: 5, day: 11, hour: 8, minute: 0 }, { zone: tz }).toJSDate();
    const at1400 = DateTime.fromObject({ year: 2026, month: 5, day: 11, hour: 14, minute: 0 }, { zone: tz }).toJSDate();

    expect(inQuietHours(quiet, at2330, tz)).toBe(true);
    expect(inQuietHours(quiet, at0300, tz)).toBe(true);
    expect(inQuietHours(quiet, at0800, tz)).toBe(false);
    expect(inQuietHours(quiet, at1400, tz)).toBe(false);
  });

  it('valida janelas de dia da semana e hora em America/Sao_Paulo', () => {
    // 2026-05-11 é segunda-feira (day=1)
    const mondayMorning = DateTime.fromObject(
      { year: 2026, month: 5, day: 11, hour: 10, minute: 0 },
      { zone: tz },
    ).toJSDate();
    const sundayMorning = DateTime.fromObject(
      { year: 2026, month: 5, day: 10, hour: 10, minute: 0 },
      { zone: tz },
    ).toJSDate();

    const weekdaysOnly = {
      windows: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }],
    };

    expect(isWindowOpen(weekdaysOnly, mondayMorning, tz)).toBe(true);
    expect(isWindowOpen(weekdaysOnly, sundayMorning, tz)).toBe(false);
  });

  it('respeita minIntervalMinutes + jitter em nextSlotDue', () => {
    const last = new Date('2026-05-11T12:00:00Z');
    const at19m = new Date('2026-05-11T12:19:00Z');
    const at22m = new Date('2026-05-11T12:22:00Z');
    const at25m = new Date('2026-05-11T12:25:00Z');

    expect(nextSlotDue(null, { minIntervalMinutes: 20, jitterMinutes: 5 }, at19m)).toBe(true);
    expect(nextSlotDue(last, { minIntervalMinutes: 20, jitterMinutes: 5 }, at19m, 3)).toBe(false);
    expect(nextSlotDue(last, { minIntervalMinutes: 20, jitterMinutes: 5 }, at22m, 3)).toBe(false);
    expect(nextSlotDue(last, { minIntervalMinutes: 20, jitterMinutes: 5 }, at25m, 3)).toBe(true);
  });
});
