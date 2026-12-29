import { addDays, isValid, parseISO, subDays } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export const APP_TIMEZONE = 'Europe/Helsinki';

/** Returns the Thursday 15:00 Europe/Helsinki deadline for a Friday match. */
export function rosterDeadlineForMatch(matchDate: Date): Date {
  if (!isValid(matchDate)) {
    throw new Error('Geçersiz maç tarihi.');
  }
  const localDate = formatInTimeZone(matchDate, APP_TIMEZONE, 'yyyy-MM-dd');
  const isoWeekday = Number(formatInTimeZone(matchDate, APP_TIMEZONE, 'i'));
  if (isoWeekday !== 5) {
    throw new Error('Maç günü Cuma olmalıdır.');
  }
  const localTime = formatInTimeZone(matchDate, APP_TIMEZONE, 'HH:mm');
  if (localTime < '21:00' || localTime > '22:00') {
    throw new Error('Maç saati Cuma günü 21.00-22.00 arasında olmalıdır (Helsinki saati).');
  }
  const thursday = subDays(parseISO(localDate), 1);
  const thursdayIso = `${thursday.getFullYear()}-${String(thursday.getMonth() + 1).padStart(2, '0')}-${String(thursday.getDate()).padStart(2, '0')}`;
  return fromZonedTime(`${thursdayIso} 15:00:00`, APP_TIMEZONE);
}

export function isFridayInHelsinki(date: Date): boolean {
  return isValid(date) && Number(formatInTimeZone(date, APP_TIMEZONE, 'i')) === 5;
}

/** Parses "GG.AA.YYYY" to "yyyy-MM-dd". Returns null on invalid input. */
export function parseTrDateInput(input: string): string | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(input.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Formats "yyyy-MM-dd" as "GG.AA.YYYY". */
export function formatTrDateInput(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return '';
  return `${match[3]}.${match[2]}.${match[1]}`;
}

/** Parses "HH:mm" or "H:mm" to "HH:mm". Returns null on invalid input. */
export function parseTimeInput(input: string): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Builds an instant from Helsinki wall-clock date and time inputs. */
export function helsinkiDateTimeToDate(dateInput: string, timeInput: string): Date | null {
  const isoDate = parseTrDateInput(dateInput);
  const time = parseTimeInput(timeInput);
  if (!isoDate || !time) return null;
  const date = fromZonedTime(`${isoDate}T${time}:00`, APP_TIMEZONE);
  return isValid(date) ? date : null;
}

/** Splits an instant into Helsinki date/time strings for admin form fields. */
export function dateToHelsinkiInputs(date: Date | string): { date: string; time: string } {
  const value = typeof date === 'string' ? new Date(date) : date;
  return {
    date: formatTrDateInput(formatInTimeZone(value, APP_TIMEZONE, 'yyyy-MM-dd')),
    time: formatInTimeZone(value, APP_TIMEZONE, 'HH:mm'),
  };
}

/** Adds calendar days to an ISO date string. */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const date = addDays(parseISO(isoDate), days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

