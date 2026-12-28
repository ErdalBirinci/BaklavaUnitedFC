-- Baklava United FC — core schema
-- All timestamps are stored as timestamptz. Roster deadlines are calculated in Europe/Helsinki.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- League, seasons, players, profiles and membership
-- ---------------------------------------------------------------------------

create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  description text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.seasons (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 80),
  starts_on date not null,
  ends_on date not null,
  is_active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  unique (league_id, name)
);

create unique index if not exists seasons_one_active_per_league
  on public.seasons (league_id) where is_active;

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 80),
  short_name text,
  jersey_number integer check (jersey_number between 1 and 99),
  position text not null default 'MID' check (position in ('GK', 'DEF', 'MID', 'FWD')),
  photo_url text,
  bio text check (bio is null or char_length(bio) <= 600),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (league_id, jersey_number)
);

create index if not exists players_league_idx on public.players (league_id) where is_active;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  league_id uuid references public.leagues(id) on delete restrict,
  player_id uuid unique references public.players(id) on delete restrict,
  email text not null,
  full_name text not null default '',
  avatar_url text,
  role text not null default 'invited' check (role in ('invited', 'manager', 'admin')),
  status text not null default 'active' check (status in ('active', 'deactivated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deactivated_at timestamptz,
  check (role = 'invited' or player_id is not null)
);

create index if not exists profiles_league_idx on public.profiles (league_id);

create table if not exists public.league_members (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'manager' check (role in ('manager', 'admin')),
  is_active boolean not null default true,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (league_id, user_id)
);

create index if not exists league_members_user_idx on public.league_members (user_id);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  email text not null,
  code text not null unique,
  role text not null default 'manager' check (role in ('manager', 'admin')),
  player_id uuid not null references public.players(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists invitations_pending_player_idx
  on public.invitations (player_id) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Matches and official statistics
-- ---------------------------------------------------------------------------

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete restrict,
  week_number integer not null check (week_number > 0),
  match_date timestamptz not null,
  roster_deadline timestamptz not null,
  status text not null default 'scheduled' check (status in (
    'scheduled', 'rosters_locked', 'in_progress', 'stats_pending',
    'pending_approval', 'completed', 'postponed', 'cancelled'
  )),
  notes text check (notes is null or char_length(notes) <= 1000),
  stats_submitted_at timestamptz,
  stats_submitted_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  approved_by uuid references public.profiles(id) on delete set null,
  approval_note text check (approval_note is null or char_length(approval_note) <= 1000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season_id, week_number),
  check (roster_deadline <= match_date)
);

create index if not exists matches_league_date_idx on public.matches (league_id, match_date);
create index if not exists matches_due_lock_idx on public.matches (roster_deadline) where status = 'scheduled';

create table if not exists public.match_teams (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  side text not null check (side in ('A', 'B')),
  name text not null check (char_length(trim(name)) between 2 and 60),
  score integer check (score between 0 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (match_id, side),
  unique (match_id, name)
);

create table if not exists public.match_participants (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  team_side text not null check (team_side in ('A', 'B')),
  played boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (match_id, player_id)
);

create table if not exists public.player_match_stats (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  team_side text not null check (team_side in ('A', 'B')),
  participated boolean not null default true,
  goals integer not null default 0 check (goals >= 0),
  assists integer not null default 0 check (assists >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (match_id, player_id)
);

create index if not exists player_match_stats_match_idx on public.player_match_stats (match_id);

-- ---------------------------------------------------------------------------
-- Fantasy teams, picks and immutable snapshots
-- ---------------------------------------------------------------------------

create table if not exists public.fantasy_teams (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete restrict,
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'locked', 'incomplete')),
  submitted_at timestamptz,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (match_id, user_id)
);

create index if not exists fantasy_teams_user_idx on public.fantasy_teams (user_id, match_id);

create table if not exists public.fantasy_picks (
  id uuid primary key default gen_random_uuid(),
  fantasy_team_id uuid not null references public.fantasy_teams(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  is_captain boolean not null default false,
  pick_order integer not null default 0 check (pick_order between 0 and 6),
  created_at timestamptz not null default now(),
  unique (fantasy_team_id, player_id),
  unique (fantasy_team_id, pick_order)
);

create unique index if not exists fantasy_picks_one_captain
  on public.fantasy_picks (fantasy_team_id) where is_captain;

create table if not exists public.fantasy_team_snapshots (
  id uuid primary key default gen_random_uuid(),
  fantasy_team_id uuid not null references public.fantasy_teams(id) on delete cascade,
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete restrict,
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  version integer not null default 1 check (version > 0),
  picks jsonb not null check (jsonb_typeof(picks) = 'array'),
  captain_player_id uuid references public.players(id) on delete restrict,
  is_complete boolean not null default false,
  snapshot_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (fantasy_team_id, version),
  unique (match_id, user_id, version)
);

create index if not exists snapshots_match_idx on public.fantasy_team_snapshots (match_id, is_complete);

-- ---------------------------------------------------------------------------
-- Scoring
-- ---------------------------------------------------------------------------

create table if not exists public.scoring_rules (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete cascade,
  winning_team_bonus numeric(5,2) not null default 4 check (winning_team_bonus >= 0),
  goal_points numeric(5,2) not null default 3 check (goal_points >= 0),
  assist_points numeric(5,2) not null default 2 check (assist_points >= 0),
  captain_multiplier numeric(5,2) not null default 1.5 check (captain_multiplier >= 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season_id)
);

create table if not exists public.fantasy_score_calculations (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete restrict,
  match_id uuid not null references public.matches(id) on delete cascade,
  scoring_rule_id uuid references public.scoring_rules(id) on delete set null,
  version integer not null default 1 check (version > 0),
  status text not null default 'published' check (status in ('published', 'superseded')),
  source_hash text not null,
  breakdown jsonb not null default '{}'::jsonb,
  team_totals jsonb not null default '{}'::jsonb,
  calculated_by uuid references public.profiles(id) on delete set null,
  calculated_at timestamptz not null default now(),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (match_id, version)
);

create unique index if not exists calculations_one_published_per_match
  on public.fantasy_score_calculations (match_id) where status = 'published';
create index if not exists calculations_match_status_idx
  on public.fantasy_score_calculations (match_id, status);

create table if not exists public.fantasy_player_scores (
  id uuid primary key default gen_random_uuid(),
  calculation_id uuid not null references public.fantasy_score_calculations(id) on delete cascade,
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete restrict,
  match_id uuid not null references public.matches(id) on delete cascade,
  fantasy_team_id uuid not null references public.fantasy_teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  is_captain boolean not null default false,
  participated boolean not null default false,
  winning_team boolean not null default false,
  goals integer not null default 0 check (goals >= 0),
  assists integer not null default 0 check (assists >= 0),
  winning_bonus_points numeric(6,2) not null default 0,
  goal_points numeric(6,2) not null default 0,
  assist_points numeric(6,2) not null default 0,
  base_points numeric(8,2) not null default 0,
  captain_multiplier numeric(5,2) not null default 1,
  final_points numeric(8,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (calculation_id, user_id, player_id)
);

create index if not exists player_scores_match_user_idx
  on public.fantasy_player_scores (match_id, user_id);
create index if not exists player_scores_calc_user_idx
  on public.fantasy_player_scores (calculation_id, user_id);
create index if not exists player_scores_player_idx
  on public.fantasy_player_scores (player_id);

create table if not exists public.weekly_awards (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  season_id uuid not null references public.seasons(id) on delete restrict,
  match_id uuid not null references public.matches(id) on delete cascade,
  award_type text not null check (award_type in (
    'weekly_champion', 'best_fantasy_manager', 'top_scorer', 'best_captain', 'most_selected'
  )),
  user_id uuid references public.profiles(id) on delete set null,
  player_id uuid references public.players(id) on delete set null,
  value numeric(8,2) not null default 0,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists weekly_awards_match_idx on public.weekly_awards (match_id, award_type);

-- ---------------------------------------------------------------------------
-- Notifications, push tokens, audit and settings
-- ---------------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  league_id uuid references public.leagues(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  match_id uuid references public.matches(id) on delete set null,
  type text not null default 'general',
  title text not null check (char_length(trim(title)) between 1 and 120),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  data jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  dedupe_key text unique,
  push_sent_at timestamptz,
  push_error text,
  push_attempts integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_pending_push_idx
  on public.notifications (created_at) where push_sent_at is null;

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('android', 'ios')),
  device_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id) where is_active;

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  league_id uuid references public.leagues(id) on delete set null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_league_idx on public.audit_logs (league_id, created_at desc);

create table if not exists public.league_settings (
  league_id uuid primary key references public.leagues(id) on delete cascade,
  timezone text not null default 'Europe/Helsinki',
  roster_lock_weekday integer not null default 4 check (roster_lock_weekday between 1 and 7),
  roster_lock_time time not null default '15:00',
  squad_size integer not null default 7 check (squad_size = 7),
  max_members integer not null default 25 check (max_members between 2 and 100),
  notifications_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

-- updated_at triggers
do $$
declare
  t text;
begin
  foreach t in array array['leagues','seasons','players','profiles','league_members','invitations','matches','match_teams','match_participants','player_match_stats','fantasy_teams','scoring_rules','push_tokens','league_settings']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
end;
$$;

-- Automatically create a private profile for every new auth user.
-- The role is always "invited" here; it can only be elevated by redeeming a valid invitation.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role, status)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 60),
    'invited',
    'active'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
