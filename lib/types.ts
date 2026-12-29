export type Role = 'admin' | 'manager' | 'invited';
export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';
export type MatchStatus =
  | 'scheduled'
  | 'rosters_locked'
  | 'in_progress'
  | 'stats_pending'
  | 'pending_approval'
  | 'completed'
  | 'postponed'
  | 'cancelled';
export type TeamStatus = 'none' | 'draft' | 'submitted' | 'locked' | 'incomplete';
export type AwardType = 'weekly_champion' | 'best_fantasy_manager' | 'top_scorer' | 'best_captain' | 'most_selected';
export type Tone = 'gold' | 'green' | 'muted' | 'danger' | 'warning' | 'info';

export interface Profile {
  id: string;
  league_id: string | null;
  player_id: string | null;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: Role;
  status: 'active' | 'deactivated';
  deactivated_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface League {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_active: boolean;
}

export interface LeagueSettings {
  league_id: string;
  timezone: string;
  roster_lock_weekday: number;
  roster_lock_time: string;
  squad_size: number;
  max_members: number;
  notifications_enabled: boolean;
  updated_at?: string;
}

export interface Season {
  id: string;
  league_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Player {
  id: string;
  league_id: string;
  full_name: string;
  short_name: string | null;
  jersey_number: number | null;
  position: Position;
  photo_url: string | null;
  bio: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface LoginCode {
  id: string;
  league_id: string;
  player_id: string;
  code: string;
  created_at?: string;
  updated_at?: string;
}

export interface MatchTeam {
  id?: string;
  match_id?: string;
  side: 'A' | 'B';
  name: string;
  score: number | null;
}

export interface Match {
  id: string;
  league_id: string;
  season_id: string;
  week_number: number;
  match_date: string;
  roster_deadline: string;
  status: MatchStatus;
  notes: string | null;
  stats_submitted_at?: string | null;
  stats_submitted_by?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  approval_note?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
  match_teams?: MatchTeam[];
}

export interface FantasyPick {
  id?: string;
  fantasy_team_id?: string;
  player_id: string;
  is_captain: boolean;
  pick_order: number;
}

export interface FantasyTeam {
  id: string;
  league_id: string;
  season_id: string;
  match_id: string;
  user_id: string;
  status: Exclude<TeamStatus, 'none'>;
  submitted_at: string | null;
  locked_at: string | null;
  picks?: FantasyPick[];
}

export interface Invitation {
  id: string;
  league_id: string;
  email: string;
  code: string;
  role: 'manager' | 'admin';
  player_id: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  players?: { full_name: string } | null;
}

export interface ScoringRule {
  id: string;
  league_id: string;
  season_id: string;
  winning_team_bonus: number;
  goal_points: number;
  assist_points: number;
  captain_multiplier: number;
  is_active: boolean;
}

export interface PlayerMatchStat {
  id?: string;
  match_id: string;
  player_id: string;
  team_side: 'A' | 'B';
  participated: boolean;
  goals: number;
  assists: number;
  players?: Pick<Player, 'full_name' | 'position' | 'jersey_number' | 'photo_url'> | null;
}

export interface OfficialLineupPlayer {
  player_id: string;
  full_name: string;
  short_name: string | null;
  jersey_number: number | null;
  position: Position;
}

export interface OfficialWeekRow {
  match_id: string;
  week_number: number;
  match_date: string;
  status: MatchStatus;
  notes: string | null;
  team_a: { name: string; score: number | null };
  team_b: { name: string; score: number | null };
  lineup_a: OfficialLineupPlayer[];
  lineup_b: OfficialLineupPlayer[];
}

export interface PlayerSeasonStat {
  player_id: string;
  league_id: string;
  season_id: string;
  full_name: string;
  short_name: string | null;
  jersey_number: number | null;
  position: Position;
  photo_url: string | null;
  bio: string | null;
  is_active: boolean;
  matches_played: number;
  matches_won: number;
  goals: number;
  assists: number;
  fantasy_points: number;
  avg_fantasy_points: number;
  stddev_points: number;
  stability_score: number;
}

export interface PlayerSelectionStat {
  season_id: string;
  player_id: string;
  league_id: string;
  full_name: string;
  position: Position;
  jersey_number: number | null;
  photo_url: string | null;
  selections: number;
  captain_selections: number;
}

export interface PlayerMatchFantasyRow {
  match_id: string;
  league_id: string;
  season_id: string;
  week_number: number;
  match_date: string;
  player_id: string;
  team_side: 'A' | 'B';
  participated: boolean;
  goals: number;
  assists: number;
  won: boolean;
  base_points: number;
  winning_team_bonus: number;
  goal_points: number;
  assist_points: number;
}

export interface WeeklyLeaderboardRow {
  match_id: string;
  league_id: string;
  season_id: string;
  week_number: number;
  user_id: string;
  manager_name: string;
  avatar_url: string | null;
  fantasy_points: number;
  rank: number;
  scored_players: number;
}

export interface SeasonLeaderboardRow {
  season_id: string;
  league_id: string;
  season_name: string;
  user_id: string;
  manager_name: string;
  avatar_url: string | null;
  total_points: number;
  matches_scored: number;
  rank: number;
}

export interface RevealedPick {
  player_id: string;
  is_captain: boolean;
  pick_order: number;
  full_name: string;
  position: Position;
  jersey_number: number | null;
  photo_url: string | null;
}

export interface RevealedTeam {
  snapshot_id: string;
  match_id: string;
  season_id: string;
  league_id: string;
  user_id: string;
  fantasy_team_id: string;
  version: number;
  captain_player_id: string | null;
  snapshot_at: string;
  manager_name: string;
  avatar_url: string | null;
  picks_detail: RevealedPick[];
}

export interface WeeklyAward {
  id: string;
  league_id: string;
  season_id: string;
  match_id: string;
  award_type: AwardType;
  user_id: string | null;
  player_id: string | null;
  value: number;
  details: Record<string, unknown>;
  created_at?: string;
}

export interface FantasyCalculation {
  id: string;
  match_id: string;
  league_id: string;
  season_id: string;
  version: number;
  status: 'published' | 'superseded';
  source_hash?: string;
  breakdown: {
    match_id?: string;
    week_number?: number;
    winning_side?: 'A' | 'B' | null;
    score_a?: number;
    score_b?: number;
    rule?: ScoringRule;
    teams?: CalculationTeamBreakdown[];
  } | Record<string, unknown>;
  team_totals: Record<string, number>;
  calculated_at: string;
  published_at: string | null;
  calculated_by?: string | null;
}

export interface CalculationPlayerBreakdown {
  player_id: string;
  player_name: string;
  position: Position;
  is_captain: boolean;
  team_side: 'A' | 'B' | null;
  participated: boolean;
  winning_team: boolean;
  goals: number;
  assists: number;
  winning_bonus_points: number;
  goal_points: number;
  assist_points: number;
  base_points: number;
  captain_multiplier: number;
  final_points: number;
}

export interface CalculationTeamBreakdown {
  user_id: string;
  manager_name: string;
  fantasy_team_id: string;
  snapshot_id: string;
  snapshot_version: number;
  captain_player_id: string | null;
  total_points: number;
  players: CalculationPlayerBreakdown[];
}

export interface FantasyPlayerScoreRow {
  id: string;
  calculation_id: string;
  match_id: string;
  user_id: string;
  player_id: string;
  fantasy_team_id: string;
  is_captain: boolean;
  participated: boolean;
  winning_team: boolean;
  goals: number;
  assists: number;
  winning_bonus_points: number;
  goal_points: number;
  assist_points: number;
  base_points: number;
  captain_multiplier: number;
  final_points: number;
  details: Record<string, unknown>;
  players?: Pick<Player, 'full_name' | 'position' | 'jersey_number' | 'photo_url'> | null;
}

export interface NotificationRow {
  id: string;
  league_id: string | null;
  user_id: string;
  match_id: string | null;
  type: string;
  title: string;
  body: string;
  data: { screen?: string; match_id?: string; [key: string]: unknown } | null;
  is_read: boolean;
  read_at: string | null;
  push_sent_at: string | null;
  push_error: string | null;
  push_attempts?: number;
  created_at: string;
  profiles?: { full_name: string } | null;
}

export interface AuditLogRow {
  id: string;
  league_id: string | null;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface HomeCurrentMatch {
  id: string;
  week_number: number;
  match_date: string;
  roster_deadline: string;
  status: MatchStatus;
  notes: string | null;
  team_a: { name: string; score: number | null };
  team_b: { name: string; score: number | null };
}

export interface HomeRecentResult {
  match_id: string;
  week_number: number;
  match_date: string;
  team_a_name: string;
  team_b_name: string;
  team_a_score: number | null;
  team_b_score: number | null;
  my_points: number;
}

export interface HomeDashboard {
  server_time: string;
  league: { id: string; name: string; description: string | null } | null;
  season: { id: string; name: string; starts_on: string; ends_on: string } | null;
  profile: { id: string; full_name: string; avatar_url: string | null; role: Role; player_id: string | null };
  current_match: HomeCurrentMatch | null;
  my_team: { status: TeamStatus; pick_count: number; submitted_at: string | null; locked_at: string | null };
  my_weekly: { points: number; rank: number } | null;
  my_season: { points: number; rank: number; matches_scored: number } | null;
  season_finalized_matches: number;
  top_five: SeasonLeaderboardRow[];
  highest_weekly: WeeklyLeaderboardRow | null;
  recent_results: HomeRecentResult[];
}
