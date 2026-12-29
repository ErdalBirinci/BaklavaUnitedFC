import type { Position } from '@/lib/types';

export interface ScoringRuleValues {
  winning_team_bonus: number;
  goal_points: number;
  assist_points: number;
  captain_multiplier: number;
}

export const OFFICIAL_RULE: ScoringRuleValues = {
  winning_team_bonus: 4,
  goal_points: 3,
  assist_points: 2,
  captain_multiplier: 1.5,
};

export const SQUAD_SIZE = 7;
export const MAX_PLAYERS = 26;

export interface PlayerPointInput {
  participated: boolean;
  onWinningTeam: boolean;
  goals: number;
  assists: number;
  isCaptain: boolean;
}

export interface PlayerPointBreakdown {
  participated: boolean;
  onWinningTeam: boolean;
  goals: number;
  assists: number;
  isCaptain: boolean;
  winningBonusPoints: number;
  goalPoints: number;
  assistPoints: number;
  basePoints: number;
  captainMultiplier: number;
  finalPoints: number;
}

export function roundPoints(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Official scoring: base = win bonus + goals*3 + assists*2; final = base * (captain ? 1.5 : 1). */
export function calculatePlayerPoints(input: PlayerPointInput, rule: ScoringRuleValues = OFFICIAL_RULE): PlayerPointBreakdown {
  const participated = Boolean(input.participated);
  const goals = participated ? Math.max(0, Number(input.goals) || 0) : 0;
  const assists = participated ? Math.max(0, Number(input.assists) || 0) : 0;
  const winningBonusPoints = participated && input.onWinningTeam ? rule.winning_team_bonus : 0;
  const goalPoints = goals * rule.goal_points;
  const assistPoints = assists * rule.assist_points;
  const basePoints = roundPoints(winningBonusPoints + goalPoints + assistPoints);
  const captainMultiplier = input.isCaptain ? rule.captain_multiplier : 1;
  const finalPoints = roundPoints(basePoints * captainMultiplier);
  return {
    participated,
    onWinningTeam: participated && input.onWinningTeam,
    goals,
    assists,
    isCaptain: Boolean(input.isCaptain),
    winningBonusPoints,
    goalPoints,
    assistPoints,
    basePoints,
    captainMultiplier,
    finalPoints,
  };
}

export function winningSide(scoreA: number, scoreB: number): 'A' | 'B' | null {
  if (scoreA > scoreB) return 'A';
  if (scoreB > scoreA) return 'B';
  return null;
}

export interface SquadSelection {
  playerIds: string[];
  captainId: string | null;
  submit: boolean;
  validPlayerIds?: string[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateSquadSelection(selection: SquadSelection): ValidationResult {
  const errors: string[] = [];
  const ids = selection.playerIds ?? [];
  const unique = new Set(ids);

  if (ids.length > SQUAD_SIZE) {
    errors.push('Kadroya en fazla 7 futbolcu seçilebilir.');
  }
  if (unique.size !== ids.length) {
    errors.push('Aynı futbolcu kadroda birden fazla kez seçilemez.');
  }
  if (selection.validPlayerIds) {
    const valid = new Set(selection.validPlayerIds);
    if (ids.some((id) => !valid.has(id))) {
      errors.push('Seçilen futbolculardan biri bu ligde aktif değil.');
    }
  }
  if (selection.submit) {
    if (ids.length !== SQUAD_SIZE) {
      errors.push('Kadroyu tamamlamak için tam 7 futbolcu seçmelisiniz.');
    }
    if (!selection.captainId) {
      errors.push('Kadroyu tamamlamak için bir kaptan seçmelisiniz.');
    }
  }
  if (selection.captainId && !unique.has(selection.captainId)) {
    errors.push('Kaptan kadrodaki futbolculardan biri olmalıdır.');
  }
  return { valid: errors.length === 0, errors };
}

export interface MatchStatEntry {
  playerId: string;
  teamSide: 'A' | 'B';
  played: boolean;
  goals: number;
  assists: number;
}

export interface MatchStatValidationInput {
  scoreA: number;
  scoreB: number;
  entries: MatchStatEntry[];
}

/** Mirrors the validation performed by admin_save_match_stats on the server. */
export function validateMatchStats(input: MatchStatValidationInput): ValidationResult {
  const errors: string[] = [];
  const { scoreA, scoreB, entries } = input;

  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0 || scoreA > 99 || scoreB > 99) {
    errors.push('Takım skorları 0 ile 99 arasında tam sayı olmalıdır.');
    return { valid: false, errors };
  }

  const seen = new Set<string>();
  let goalsA = 0;
  let goalsB = 0;
  let assistsA = 0;
  let assistsB = 0;

  for (const entry of entries) {
    if (seen.has(entry.playerId)) {
      errors.push('Aynı oyuncu için birden fazla istatistik satırı gönderilemez.');
      continue;
    }
    seen.add(entry.playerId);
    if (entry.teamSide !== 'A' && entry.teamSide !== 'B') {
      errors.push('Oyuncu takım tarafı A veya B olmalıdır.');
      continue;
    }
    if (!Number.isInteger(entry.goals) || !Number.isInteger(entry.assists) || entry.goals < 0 || entry.assists < 0) {
      errors.push('Gol ve asist sayıları sıfır veya pozitif tam sayı olmalıdır.');
      continue;
    }
    if (!entry.played && (entry.goals > 0 || entry.assists > 0)) {
      errors.push('Oynamayan bir oyuncu için gol veya asist girilemez.');
    }
    const teamScore = entry.teamSide === 'A' ? scoreA : scoreB;
    if (entry.goals > teamScore) {
      errors.push('Bir oyuncunun gol sayısı takımının toplam skorundan fazla olamaz.');
    }
    if (entry.teamSide === 'A') {
      goalsA += entry.goals;
      assistsA += entry.assists;
    } else {
      goalsB += entry.goals;
      assistsB += entry.assists;
    }
  }

  if (goalsA !== scoreA) {
    errors.push(`Takım A için girilen gollerin toplamı (${goalsA}) takım skoru (${scoreA}) ile uyuşmuyor.`);
  }
  if (goalsB !== scoreB) {
    errors.push(`Takım B için girilen gollerin toplamı (${goalsB}) takım skoru (${scoreB}) ile uyuşmuyor.`);
  }
  if (assistsA > scoreA) {
    errors.push('Takım A için asist toplamı gol sayısından fazla olamaz.');
  }
  if (assistsB > scoreB) {
    errors.push('Takım B için asist toplamı gol sayısından fazla olamaz.');
  }
  return { valid: errors.length === 0, errors };
}

export const SQUAD_TARGET_FORMATION: Record<Position, number> = { GK: 1, DEF: 2, MID: 2, FWD: 2 };

/**
 * Fills the empty squad slots with the best available players, preferring
 * missing positions in a balanced 1-2-2-2 shape. Players already selected
 * are never suggested again.
 */
export function suggestSquadPlayers<T extends { id: string; position: Position }>(
  players: T[],
  selectedIds: string[],
  scoreById: Record<string, number>,
  target: Record<Position, number> = SQUAD_TARGET_FORMATION,
): T[] {
  const selected = new Set(selectedIds);
  const remaining = Math.max(0, 7 - selected.size);
  if (remaining === 0) return [];

  const selectedCounts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const player of players) {
    if (selected.has(player.id)) selectedCounts[player.position] += 1;
  }

  const available = players.filter((player) => !selected.has(player.id));
  const score = (player: T) => Number(scoreById[player.id] ?? 0);
  const needs: Record<Position, number> = {
    GK: Math.max(0, target.GK - selectedCounts.GK),
    DEF: Math.max(0, target.DEF - selectedCounts.DEF),
    MID: Math.max(0, target.MID - selectedCounts.MID),
    FWD: Math.max(0, target.FWD - selectedCounts.FWD),
  };
  const picked: T[] = [];
  const pickedIds = new Set<string>();

  while (picked.length < remaining) {
    const needPositions = (['GK', 'DEF', 'MID', 'FWD'] as Position[]).filter((position) => needs[position] > 0);
    const candidates = available
      .filter((player) => !pickedIds.has(player.id) && (needPositions.length === 0 || needPositions.includes(player.position)))
      .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
    const best = candidates[0] ?? available.find((player) => !pickedIds.has(player.id));
    if (!best) break;
    picked.push(best);
    pickedIds.add(best.id);
    if (needs[best.position] > 0) needs[best.position] -= 1;
  }

  return picked;
}

export interface RankEntry {
  id: string;
  score: number;
}

export interface RankedEntry extends RankEntry {
  rank: number;
}

/** Competition ranking: 100, 90, 90, 80 -> 1, 2, 2, 4. Ties are never split. */
export function competitionRanks(entries: RankEntry[]): RankedEntry[] {
  const sorted = [...entries].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return sorted.map((entry, index) => {
    const firstIndex = sorted.findIndex((item) => item.score === entry.score);
    return { ...entry, rank: firstIndex + 1 };
  });
}
