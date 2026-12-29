import { describe, expect, it } from 'vitest';
import {
  APP_TIMEZONE,
  dateToHelsinkiInputs,
  helsinkiDateTimeToDate,
  isFridayInHelsinki,
  parseTimeInput,
  parseTrDateInput,
  rosterDeadlineForMatch,
} from '@/lib/dates';
import { formatPoints, countdownParts, invitationStatus, matchStatusLabel, teamStatusLabel } from '@/lib/format';
import { isValidEmail, normalizeInviteCode, validateFullName, validateInviteCode, validatePassword } from '@/lib/validation';

describe('kadro son tarihi (Europe/Helsinki)', () => {
  it('kış saati: Cuma maçının son tarihi Perşembe 15:00 Helsinki (UTC+2) = 13:00 UTC', () => {
    const matchDate = new Date('2026-01-09T19:00:00Z'); // Friday 21:00 Helsinki
    const deadline = rosterDeadlineForMatch(matchDate);
    expect(deadline.toISOString()).toBe('2026-01-08T13:00:00.000Z');
  });

  it('yaz saati: Cuma maçının son tarihi Perşembe 15:00 Helsinki (UTC+3) = 12:00 UTC', () => {
    const matchDate = new Date('2026-07-10T18:00:00Z'); // Friday 21:00 Helsinki
    const deadline = rosterDeadlineForMatch(matchDate);
    expect(deadline.toISOString()).toBe('2026-07-09T12:00:00.000Z');
  });

  it('yaz saati geçiş haftasında doğru saat dilimini kullanır', () => {
    // DST starts Sunday 29 March 2026; Friday 27 March is still winter time (UTC+2).
    const before = rosterDeadlineForMatch(new Date('2026-03-27T19:00:00Z'));
    expect(before.toISOString()).toBe('2026-03-26T13:00:00.000Z');
    // Friday 3 April 2026 is summer time (UTC+3).
    const after = rosterDeadlineForMatch(new Date('2026-04-03T18:00:00Z'));
    expect(after.toISOString()).toBe('2026-04-02T12:00:00.000Z');
  });

  it('Cuma olmayan maç gününü reddeder', () => {
    expect(() => rosterDeadlineForMatch(new Date('2026-01-08T18:00:00Z'))).toThrow(/Cuma/);
    expect(() => rosterDeadlineForMatch(new Date('2026-01-09T18:00:00Z'))).toThrow(/21\.00-22\.00/);
    expect(() => rosterDeadlineForMatch(new Date('2026-01-09T20:01:00Z'))).toThrow(/21\.00-22\.00/);
    expect(() => rosterDeadlineForMatch(new Date('invalid'))).toThrow();
  });

  it('Helsinki saatiyle Cuma kontrolü yapar', () => {
    expect(isFridayInHelsinki(new Date('2026-01-09T18:00:00Z'))).toBe(true);
    // Thursday 23:30 UTC is Friday 01:30 in Helsinki (UTC+2).
    expect(isFridayInHelsinki(new Date('2026-01-08T23:30:00Z'))).toBe(true);
    expect(isFridayInHelsinki(new Date('2026-01-08T21:00:00Z'))).toBe(false);
  });

  it('GG.AA.YYYY tarihini ISO tarihe çevirir ve geçersizleri reddeder', () => {
    expect(parseTrDateInput('08.01.2027')).toBe('2027-01-08');
    expect(parseTrDateInput('8.1.2027')).toBe('2027-01-08');
    expect(parseTrDateInput('31.02.2027')).toBeNull();
    expect(parseTrDateInput('2027-01-08')).toBeNull();
    expect(parseTrDateInput('')).toBeNull();
  });

  it('SS:DD saatini doğrular', () => {
    expect(parseTimeInput('9:05')).toBe('09:05');
    expect(parseTimeInput('23:59')).toBe('23:59');
    expect(parseTimeInput('24:00')).toBeNull();
    expect(parseTimeInput('12:60')).toBeNull();
  });

  it('Helsinki yerel tarih/saatini doğru UTC anına çevirir', () => {
    expect(helsinkiDateTimeToDate('09.01.2026', '21:00')?.toISOString()).toBe('2026-01-09T19:00:00.000Z');
    expect(helsinkiDateTimeToDate('10.07.2026', '21:00')?.toISOString()).toBe('2026-07-10T18:00:00.000Z');
    expect(helsinkiDateTimeToDate('geçersiz', '21:00')).toBeNull();
  });

  it('UTC anını Helsinki tarih/saat girişlerine böler', () => {
    const inputs = dateToHelsinkiInputs('2026-07-10T18:00:00.000Z');
    expect(inputs).toEqual({ date: '10.07.2026', time: '21:00' });
    expect(APP_TIMEZONE).toBe('Europe/Helsinki');
  });
});

describe('Türkçe biçimlendirme yardımcıları', () => {
  it('puanları Türkçe ondalık virgülle biçimlendirir', () => {
    expect(formatPoints(18)).toBe('18');
    expect(formatPoints(16.5, true)).toBe('16,5 puan');
    expect(formatPoints(4.5)).toBe('4,5');
    expect(formatPoints(12.25)).toBe('12,25');
    expect(formatPoints(null)).toBe('0');
  });

  it('geri sayım metnini üretir', () => {
    const now = new Date('2026-01-08T12:00:00Z').getTime();
    const parts = countdownParts('2026-01-08T13:00:00Z', now);
    expect(parts.expired).toBe(false);
    expect(parts.hours).toBe(1);
    expect(parts.minutes).toBe(0);
    expect(parts.compact).toBe('01:00:00');
    expect(countdownParts('2026-01-08T11:59:00Z', now).expired).toBe(true);
  });

  it('durum etiketleri Türkçedir', () => {
    expect(matchStatusLabel('pending_approval')).toBe('Onay Bekliyor');
    expect(matchStatusLabel('rosters_locked')).toBe('Kadrolar Kilitlendi');
    expect(teamStatusLabel('incomplete')).toBe('Eksik');
  });

  it('davet durumunu süresiyle birlikte değerlendirir', () => {
    expect(invitationStatus({ status: 'pending', expires_at: '2999-01-01T00:00:00Z' }).label).toBe('Bekliyor');
    expect(invitationStatus({ status: 'pending', expires_at: '2000-01-01T00:00:00Z' }).label).toBe('Süresi Doldu');
    expect(invitationStatus({ status: 'accepted', expires_at: '2000-01-01T00:00:00Z' }).label).toBe('Kabul Edildi');
  });
});

describe('form doğrulama', () => {
  it('e-posta doğrulaması', () => {
    expect(isValidEmail('uye@baklava.test')).toBe(true);
    expect(isValidEmail('gecersiz')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });

  it('şifre en az 8 karakter', () => {
    expect(validatePassword('Baklava1')).toBeNull();
    expect(validatePassword('kisa')).toContain('8');
    expect(validatePassword('x'.repeat(80))).toContain('72');
  });

  it('ad soyad 2-60 karakter', () => {
    expect(validateFullName('Ali Can')).toBeNull();
    expect(validateFullName('A')).toContain('2');
    expect(validateFullName('A'.repeat(70))).toContain('60');
  });

  it('davet kodu 10 karakter olmalı ve normalize edilir', () => {
    expect(normalizeInviteCode(' ab cd ef 1234 ')).toBe('ABCDEF1234');
    expect(validateInviteCode('ABCDEF1234')).toBeNull();
    expect(validateInviteCode('KISA')).toContain('10');
  });
});
