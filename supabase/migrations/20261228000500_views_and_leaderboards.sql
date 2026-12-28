-- Baklava United FC — read models, leaderboards and player analytics
-- Views use security_invoker so Row Level Security of the querying user applies.

-- Weekly ranking: every active manager appears. Equal points share the same rank.
create or replace view public.v_weekly_leaderboard
with (security_invoker = true) as
select
  m.id as match_id,
  m.league_id,
  m.season_id,
  m.week_number,
  p.id as user_id,
  p.full_name as manager_name,
  p.avatar_url,
  coalesce(sum(fps.final_points), 0)::numeric(8,2) as fantasy_points,
  rank() over (partition by m.id order by coalesce(sum(fps.final_points), 0) desc)::integer as rank,
  count(fps.id)::integer as scored_players
from public.matches m
join public.league_members lm on lm.league_id = m.league_id and lm.is_active
join public.profiles p on p.id = lm.user_id and p.status = 'active'
left join public.fantasy_score_calculations c on c.match_id = m.id and c.status = 'published'
left join public.fantasy_player_scores fps on fps.calculation_id = c.id and fps.user_id = p.id
where m.status = 'completed'
group by m.id, m.league_id, m.season_id, m.week_number, p.id, p.full_name, p.avatar_url;

-- Season ranking: sum of all finalized weekly fantasy points. Competition ranking (1,2,2,4).
create or replace view public.v_season_leaderboard
with (security_invoker = true) as
select
  se.id as season_id,
  se.league_id,
  se.name as season_name,
  p.id as user_id,
  p.full_name as manager_name,
  p.avatar_url,
  coalesce(sum(fps.final_points), 0)::numeric(10,2) as total_points,
  count(distinct m.id) filter (where fps.id is not null)::integer as matches_scored,
  rank() over (partition by se.id order by coalesce(sum(fps.final_points), 0) desc)::integer as rank
from public.seasons se
join public.league_members lm on lm.league_id = se.league_id and lm.is_active
join public.profiles p on p.id = lm.user_id and p.status = 'active'
left join public.matches m on m.season_id = se.id and m.status = 'completed'
left join public.fantasy_score_calculations c on c.match_id = m.id and c.status = 'published'
left join public.fantasy_player_scores fps on fps.calculation_id = c.id and fps.user_id = p.id
group by se.id, se.league_id, se.name, p.id, p.full_name, p.avatar_url;

-- Base fantasy value of a real player per finalized match (before captain multiplier).
create or replace view public.v_player_match_fantasy
with (security_invoker = true) as
select
  m.id as match_id,
  m.league_id,
  m.season_id,
  m.week_number,
  m.match_date,
  pms.player_id,
  pms.team_side,
  pms.participated,
  case when pms.participated then pms.goals else 0 end as goals,
  case when pms.participated then pms.assists else 0 end as assists,
  w.won,
  case when pms.participated then
    (case when w.won then r.winning_team_bonus else 0 end)
    + pms.goals * r.goal_points
    + pms.assists * r.assist_points
  else 0 end::numeric(8,2) as base_points,
  r.winning_team_bonus,
  r.goal_points,
  r.assist_points
from public.matches m
join public.match_teams ta on ta.match_id = m.id and ta.side = 'A'
join public.match_teams tb on tb.match_id = m.id and tb.side = 'B'
join public.player_match_stats pms on pms.match_id = m.id
join public.scoring_rules r on r.season_id = m.season_id and r.is_active
cross join lateral (
  select (
    pms.participated and (
      (pms.team_side = 'A' and ta.score > tb.score) or
      (pms.team_side = 'B' and tb.score > ta.score)
    )
  ) as won
) w
where m.status = 'completed' and ta.score is not null and tb.score is not null;

-- Player profile statistics for every player and every season in the league.
create or replace view public.v_player_season_stats
with (security_invoker = true) as
select
  p.id as player_id,
  p.league_id,
  se.id as season_id,
  p.full_name,
  p.short_name,
  p.jersey_number,
  p.position,
  p.photo_url,
  p.bio,
  p.is_active,
  count(pmf.match_id) filter (where pmf.participated)::integer as matches_played,
  count(pmf.match_id) filter (where pmf.won)::integer as matches_won,
  coalesce(sum(pmf.goals) filter (where pmf.participated), 0)::integer as goals,
  coalesce(sum(pmf.assists) filter (where pmf.participated), 0)::integer as assists,
  coalesce(sum(pmf.base_points), 0)::numeric(8,2) as fantasy_points,
  coalesce(round(avg(pmf.base_points) filter (where pmf.participated), 2), 0)::numeric(8,2) as avg_fantasy_points,
  coalesce(round(stddev_samp(pmf.base_points) filter (where pmf.participated), 2), 0)::numeric(8,2) as stddev_points,
  round(100.0 / (1.0 + coalesce(stddev_samp(pmf.base_points) filter (where pmf.participated), 0)), 1)::numeric(5,1) as stability_score
from public.players p
join public.seasons se on se.league_id = p.league_id
left join public.v_player_match_fantasy pmf on pmf.player_id = p.id and pmf.season_id = se.id
group by p.id, p.league_id, se.id, p.full_name, p.short_name, p.jersey_number, p.position, p.photo_url, p.bio, p.is_active;

-- Selection popularity from the latest complete snapshot of each manager for revealed matches.
create or replace view public.v_player_selection_stats
with (security_invoker = true) as
with latest as (
  select distinct on (s.match_id, s.user_id)
    s.match_id, s.season_id, s.user_id, s.picks
  from public.fantasy_team_snapshots s
  join public.fantasy_teams ft on ft.id = s.fantasy_team_id and ft.status = 'locked'
  join public.matches m on m.id = s.match_id
  where s.is_complete = true
    and m.status in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled')
    and m.roster_deadline <= now()
  order by s.match_id, s.user_id, s.version desc
),
expanded as (
  select l.season_id, (e->>'player_id')::uuid as player_id, coalesce((e->>'is_captain')::boolean, false) as is_captain
  from latest l
  cross join lateral jsonb_array_elements(l.picks) as e
)
select
  x.season_id,
  x.player_id,
  pl.league_id,
  pl.full_name,
  pl.position,
  pl.jersey_number,
  pl.photo_url,
  count(*)::integer as selections,
  count(*) filter (where x.is_captain)::integer as captain_selections
from expanded x
join public.players pl on pl.id = x.player_id
group by x.season_id, x.player_id, pl.league_id, pl.full_name, pl.position, pl.jersey_number, pl.photo_url;

-- Revealed fantasy teams: only complete, locked snapshots after the roster deadline.
-- Underlying RLS hides these rows from other managers until the lock has happened.
create or replace view public.v_revealed_fantasy_teams
with (security_invoker = true) as
with latest as (
  select distinct on (s.match_id, s.user_id)
    s.id as snapshot_id, s.match_id, s.season_id, s.league_id, s.user_id, s.fantasy_team_id,
    s.version, s.picks, s.captain_player_id, s.snapshot_at
  from public.fantasy_team_snapshots s
  join public.fantasy_teams ft on ft.id = s.fantasy_team_id and ft.status = 'locked'
  join public.matches m on m.id = s.match_id
  where s.is_complete = true
    and m.status in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled')
    and m.roster_deadline <= now()
  order by s.match_id, s.user_id, s.version desc
)
select
  l.snapshot_id,
  l.match_id,
  l.season_id,
  l.league_id,
  l.user_id,
  l.fantasy_team_id,
  l.version,
  l.captain_player_id,
  l.snapshot_at,
  pr.full_name as manager_name,
  pr.avatar_url,
  (
    select jsonb_agg(jsonb_build_object(
      'player_id', e->>'player_id',
      'is_captain', coalesce((e->>'is_captain')::boolean, false),
      'pick_order', coalesce((e->>'pick_order')::integer, 0),
      'full_name', pl.full_name,
      'position', pl.position,
      'jersey_number', pl.jersey_number,
      'photo_url', pl.photo_url
    ) order by coalesce((e->>'pick_order')::integer, 0))
    from jsonb_array_elements(l.picks) as e
    join public.players pl on pl.id = (e->>'player_id')::uuid
  ) as picks_detail
from latest l
join public.profiles pr on pr.id = l.user_id;
