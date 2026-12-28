-- Baklava United FC — fix get_home_dashboard runtime errors.
--
-- 1) jsonb_each_text returns text values; COALESCE(text, integer) failed with
--    "COALESCE types text and integer cannot be matched" for every signed-in user.
--    Cast the extracted team total to numeric before COALESCE.
-- 2) v_weekly and v_season_row were untyped record variables. Before a match or
--    season is scored, their structure is indeterminate and building the JSON
--    response raised "The tuple structure of a not-yet-assigned record is
--    indeterminate." They now use the leaderboard view row types.

create or replace function public.get_home_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_season public.seasons;
  v_match public.matches;
  v_weekly public.v_weekly_leaderboard;
  v_season_row public.v_season_leaderboard;
  v_has_weekly boolean := false;
  v_has_season_row boolean := false;
  v_team public.fantasy_teams;
  v_pick_count integer := 0;
  v_top_five jsonb := '[]'::jsonb;
  v_recent jsonb := '[]'::jsonb;
  v_highest_weekly jsonb := null;
  v_finalized_count integer := 0;
  v_team_a public.match_teams;
  v_team_b public.match_teams;
begin
  select * into v_profile from public.profiles where id = public.current_user_id() and status = 'active' and role in ('manager', 'admin');
  if not found then
    raise exception 'Bu işlem için aktif bir lig üyeliği gerekli.' using errcode = '42501';
  end if;

  select * into v_season from public.seasons where league_id = v_profile.league_id and is_active limit 1;

  if v_season.id is not null then
    select * into v_match from public.matches
    where season_id = v_season.id
    order by
      case when status in ('scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then 0 else 1 end,
      case when status in ('scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then match_date end asc,
      match_date desc
    limit 1;
  end if;

  if v_match.id is not null then
    select * into v_team_a from public.match_teams where match_id = v_match.id and side = 'A';
    select * into v_team_b from public.match_teams where match_id = v_match.id and side = 'B';

    select * into v_team from public.fantasy_teams where match_id = v_match.id and user_id = v_profile.id;
    if found then
      select count(*) into v_pick_count from public.fantasy_picks where fantasy_team_id = v_team.id;
    end if;

    if v_match.status = 'completed' then
      select * into v_weekly from public.v_weekly_leaderboard where match_id = v_match.id and user_id = v_profile.id;
      v_has_weekly := found;
      select to_jsonb(w) into v_highest_weekly from public.v_weekly_leaderboard w
      where w.match_id = v_match.id order by w.rank asc limit 1;
    end if;
  end if;

  if v_season.id is not null then
    select count(*) into v_finalized_count from public.matches where season_id = v_season.id and status = 'completed';

    select jsonb_agg(to_jsonb(t) order by t.rank asc, t.manager_name asc) into v_top_five
    from (
      select * from public.v_season_leaderboard
      where season_id = v_season.id and rank <= 5
      order by rank asc, manager_name asc
      limit 5
    ) as t;

    select * into v_season_row from public.v_season_leaderboard where season_id = v_season.id and user_id = v_profile.id;
    v_has_season_row := found;
    if v_finalized_count = 0 then
      v_top_five := '[]'::jsonb;
      v_has_season_row := false;
    end if;

    select coalesce(jsonb_agg(to_jsonb(r) order by r.match_date desc), '[]'::jsonb) into v_recent
    from (
      select
        m.id as match_id, m.week_number, m.match_date,
        ta.name as team_a_name, tb.name as team_b_name, ta.score as team_a_score, tb.score as team_b_score,
        coalesce((v_team_totals.value)::numeric, 0) as my_points
      from (
        select m2.id, m2.week_number, m2.match_date
        from public.matches m2
        where m2.season_id = v_season.id and m2.status = 'completed'
        order by m2.match_date desc
        limit 3
      ) m
      join public.match_teams ta on ta.match_id = m.id and ta.side = 'A'
      join public.match_teams tb on tb.match_id = m.id and tb.side = 'B'
      left join public.fantasy_score_calculations c on c.match_id = m.id and c.status = 'published'
      left join lateral (
        select k.value from jsonb_each_text(c.team_totals) as k(key, value)
        where k.key = v_profile.id::text
      ) as v_team_totals on true
    ) r;
  end if;

  return jsonb_build_object(
    'server_time', now(),
    'league', (select jsonb_build_object('id', l.id, 'name', l.name, 'description', l.description) from public.leagues l where l.id = v_profile.league_id),
    'season', case when v_season.id is null then null else jsonb_build_object('id', v_season.id, 'name', v_season.name, 'starts_on', v_season.starts_on, 'ends_on', v_season.ends_on) end,
    'profile', jsonb_build_object('id', v_profile.id, 'full_name', v_profile.full_name, 'avatar_url', v_profile.avatar_url, 'role', v_profile.role, 'player_id', v_profile.player_id),
    'current_match', case when v_match.id is null then null else jsonb_build_object(
      'id', v_match.id, 'week_number', v_match.week_number, 'match_date', v_match.match_date,
      'roster_deadline', v_match.roster_deadline, 'status', v_match.status, 'notes', v_match.notes,
      'team_a', jsonb_build_object('name', v_team_a.name, 'score', v_team_a.score),
      'team_b', jsonb_build_object('name', v_team_b.name, 'score', v_team_b.score)
    ) end,
    'my_team', jsonb_build_object(
      'status', coalesce(v_team.status, 'none'), 'pick_count', v_pick_count,
      'submitted_at', v_team.submitted_at, 'locked_at', v_team.locked_at
    ),
    'my_weekly', case when not v_has_weekly then null else jsonb_build_object('points', v_weekly.fantasy_points, 'rank', v_weekly.rank) end,
    'my_season', case when not v_has_season_row then null else jsonb_build_object('points', v_season_row.total_points, 'rank', v_season_row.rank, 'matches_scored', v_season_row.matches_scored) end,
    'season_finalized_matches', v_finalized_count,
    'top_five', coalesce(v_top_five, '[]'::jsonb),
    'highest_weekly', v_highest_weekly,
    'recent_results', coalesce(v_recent, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_home_dashboard() from public, anon;
grant execute on function public.get_home_dashboard() to authenticated, service_role;
