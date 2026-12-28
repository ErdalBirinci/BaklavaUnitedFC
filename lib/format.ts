import { tr } from 'date-fns/locale';
import { formatInTimeZone } from 'date-fns-tz';
import { APP_TIMEZONE, rosterDeadlineForMatch } from '@/lib/dates';
import type { AwardType, Invitation, MatchStatus, Position, Role, TeamStatus, Tone } from '@/lib/types';

export function toNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function formatPoints(value: unknown, withUnit = false): string {
  const n = toNumber(value, 0);
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  const text = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2).replace(/0+$/, '').replace('.', ',');
  return withUnit ? `${text} puan` : text;
}

export function formatMultiplier(value: unknown): string {
  return `${formatPoints(value)}x`;
}

function safeDate(iso: string | Date | null | undefined): Date | null {
  if (!iso) return null;
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTR(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return formatInTimeZone(date, APP_TIMEZONE, 'd MMMM yyyy EEEE', { locale: tr });
}

export function formatDateOnlyTR(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const date = safeDate(`${isoDate}T12:00:00Z`);
  if (!date) return '—';
  return formatInTimeZone(date, APP_TIMEZONE, 'd MMMM yyyy', { locale: tr });
}

export function formatDateTimeTR(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return `${formatInTimeZone(date, APP_TIMEZONE, 'd MMMM yyyy EEEE', { locale: tr })} · ${formatInTimeZone(date, APP_TIMEZONE, 'HH:mm')}`;
}

export function formatShortDateTimeTR(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return formatInTimeZone(date, APP_TIMEZONE, 'dd.MM.yyyy HH:mm');
}

export function formatShortDateTR(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return formatInTimeZone(date, APP_TIMEZONE, 'dd.MM.yyyy');
}

export function formatTimeTR(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return formatInTimeZone(date, APP_TIMEZONE, 'HH:mm');
}

export function formatDeadlineTR(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return `${formatInTimeZone(date, APP_TIMEZONE, 'EEEE, d MMMM yyyy', { locale: tr })} · ${formatInTimeZone(date, APP_TIMEZONE, 'HH:mm')} (Helsinki)`;
}

export function deadlineForMatchDate(matchDateIso: string): string | null {
  const date = safeDate(matchDateIso);
  if (!date) return null;
  try {
    return formatDeadlineTR(rosterDeadlineForMatch(date).toISOString());
  } catch {
    return null;
  }
}

export interface CountdownParts {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  text: string;
  compact: string;
}

export function countdownParts(deadlineIso: string | null | undefined, nowMs: number): CountdownParts {
  const deadline = safeDate(deadlineIso);
  if (!deadline) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0, text: 'Süre doldu', compact: '00:00:00' };
  }
  let remaining = Math.max(0, Math.floor((deadline.getTime() - nowMs) / 1000));
  const expired = deadline.getTime() <= nowMs;
  const days = Math.floor(remaining / 86400);
  remaining -= days * 86400;
  const hours = Math.floor(remaining / 3600);
  remaining -= hours * 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining - minutes * 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const compact = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  const text = expired ? 'Kadro kilidi kapandı' : days > 0 ? `${days} gün ${compact}` : compact;
  return { expired, days, hours, minutes, seconds, text, compact };
}

export function getInitials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return (parts[0][0] + parts[parts.length - 1][0]).toLocaleUpperCase('tr-TR');
}

export function trLower(value: string): string {
  return value.toLocaleLowerCase('tr-TR');
}

export const POSITION_LABELS: Record<Position, string> = {
  GK: 'Kaleci',
  DEF: 'Defans',
  MID: 'Orta Saha',
  FWD: 'Forvet',
};

export const POSITION_ORDER: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

export function positionLabel(position: Position | string): string {
  return POSITION_LABELS[position as Position] ?? String(position);
}

export const MATCH_STATUS_LABELS: Record<MatchStatus, string> = {
  scheduled: 'Planlandı',
  rosters_locked: 'Kadrolar Kilitlendi',
  in_progress: 'Devam Ediyor',
  stats_pending: 'İstatistik Bekleniyor',
  pending_approval: 'Onay Bekliyor',
  completed: 'Tamamlandı',
  postponed: 'Ertelendi',
  cancelled: 'İptal Edildi',
};

export const MATCH_STATUS_TONES: Record<MatchStatus, Tone> = {
  scheduled: 'gold',
  rosters_locked: 'info',
  in_progress: 'green',
  stats_pending: 'warning',
  pending_approval: 'warning',
  completed: 'green',
  postponed: 'muted',
  cancelled: 'danger',
};

export function matchStatusLabel(status: string): string {
  return MATCH_STATUS_LABELS[status as MatchStatus] ?? status;
}

export function matchStatusTone(status: string): Tone {
  return MATCH_STATUS_TONES[status as MatchStatus] ?? 'muted';
}

export const TEAM_STATUS_LABELS: Record<TeamStatus, string> = {
  none: 'Kadro Oluşturulmadı',
  draft: 'Taslak',
  submitted: 'Tamamlandı',
  locked: 'Kilitlendi',
  incomplete: 'Eksik',
};

export function teamStatusLabel(status: string): string {
  return TEAM_STATUS_LABELS[status as TeamStatus] ?? status;
}

export function teamStatusTone(status: string): Tone {
  switch (status) {
    case 'submitted':
    case 'locked':
      return 'green';
    case 'draft':
      return 'warning';
    case 'incomplete':
      return 'danger';
    default:
      return 'muted';
  }
}

export function roleLabel(role: Role | string): string {
  if (role === 'admin') return 'Yönetici';
  if (role === 'manager') return 'Oyuncu';
  return 'Davetli';
}

export function invitationStatus(inv: Pick<Invitation, 'status' | 'expires_at'>): { key: string; label: string; tone: Tone } {
  if (inv.status === 'accepted') return { key: 'accepted', label: 'Kabul Edildi', tone: 'green' };
  if (inv.status === 'revoked') return { key: 'revoked', label: 'İptal Edildi', tone: 'muted' };
  if (inv.status === 'expired' || new Date(inv.expires_at).getTime() <= Date.now()) {
    return { key: 'expired', label: 'Süresi Doldu', tone: 'danger' };
  }
  return { key: 'pending', label: 'Bekliyor', tone: 'warning' };
}

export const AWARD_LABELS: Record<AwardType, string> = {
  weekly_champion: 'Haftanın Şampiyonu',
  best_fantasy_manager: 'Haftanın En İyi Fantasy Yöneticisi',
  top_scorer: 'Haftanın Golcüsü',
  best_captain: 'Haftanın En İyi Kaptan Tercihi',
  most_selected: 'Haftanın En Çok Seçilen Oyuncusu',
};

export const AWARD_DESCRIPTIONS: Record<AwardType, string> = {
  weekly_champion: 'Haftanın maçını kazanan takım.',
  best_fantasy_manager: 'Haftanın en yüksek fantasy puanına ulaşan yönetici.',
  top_scorer: 'Haftanın en çok gol atan futbolcusu.',
  best_captain: 'Kaptanı en yüksek puanı kazandıran yönetici.',
  most_selected: 'Tamamlanan kadrolarda en çok tercih edilen futbolcu.',
};

export const AWARD_ICONS: Record<AwardType, string> = {
  weekly_champion: 'trophy',
  best_fantasy_manager: 'ribbon',
  top_scorer: 'football',
  best_captain: 'star',
  most_selected: 'people',
};

export function errorMessageForNotification(error: string | null): string {
  if (!error) return '';
  if (error.length > 90) return `${error.slice(0, 90)}…`;
  return error;
}

export function pluralize(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
