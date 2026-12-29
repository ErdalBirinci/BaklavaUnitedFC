-- Baklava United FC — live match tracking for admins.
-- During the match an admin taps goal/assist buttons per player. Each tap is
-- saved immediately; a goal also moves the team's score up by one. The score
-- can still be written directly from the live screen.

create or replace function public.admin_live_match_event(
  p_match_id uuid,
  p_player_id uuid,
  p_field text,
  p_delta integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_stat public.player_match_stats;
  v_player public.players;
  v_field text := lower(trim(coalesce(p_field, '')));
  v_delta integer := coalesce(p_delta, 0);
  v_old integer;
  v_new integer;
  v_applied integer;
  v_score_a integer;
  v_score_b integer;
  v_team_name text;
begin
  v_admin := public._require_admin();
  perform public.process_roster_deadlines();

  select * into v_match
  from public.matches
  where id = p_match_id and league_id = v_admin.league_id
  for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status not in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then
    raise exception 'Canlı takip için maçın kadro kilidi uygulanmış veya maç başlamış olmalıdır.';
  end if;

  if v_field not in ('goals', 'assists') then
    raise exception 'İstatistik alanı gol veya asist olmalıdır.';
  end if;
  if v_delta not in (-1, 1) then
    raise exception 'Gol veya asist yalnızca birer birer artırılıp azaltılabilir.';
  end if;

  select * into v_stat
  from public.player_match_stats
  where match_id = p_match_id and player_id = p_player_id and participated
  for update;
  if not found then
    raise exception 'Oyuncu bu maçın resmi kadrosunda değil.';
  end if;

  select * into v_player from public.players where id = p_player_id and league_id = v_admin.league_id;

  if v_field = 'goals' then
    v_old := v_stat.goals;
  else
    v_old := v_stat.assists;
  end if;
  v_new := greatest(0, v_old + v_delta);
  v_applied := v_new - v_old;

  if v_old <> v_new then
    if v_field = 'goals' then
      update public.player_match_stats
      set goals = v_new, updated_at = now()
      where id = v_stat.id;

      -- A goal always moves the score of the scorer's team by the same amount.
      if v_applied <> 0 then
        update public.match_teams
        set score = least(99, greatest(0, coalesce(score, 0) + v_applied)),
            updated_at = now()
        where match_id = p_match_id and side = v_stat.team_side;
      end if;
    else
      update public.player_match_stats
      set assists = v_new, updated_at = now()
      where id = v_stat.id;
    end if;

    select name into v_team_name from public.match_teams where match_id = p_match_id and side = v_stat.team_side;
    perform public._log_audit(
      v_admin.league_id,
      'match.live_event',
      'match',
      p_match_id,
      v_match.week_number || '. hafta canlı takip: ' || coalesce(v_player.full_name, 'Oyuncu') || ' ' ||
        case when v_field = 'goals' then 'gol' else 'asist' end ||
        case when v_applied > 0 then ' +1' else ' -1' end || ' (' || v_new || ')',
      jsonb_build_object(
        'player_id', p_player_id,
        'team_side', v_stat.team_side,
        'field', v_field,
        'old_value', v_old,
        'new_value', v_new,
        'applied', v_applied
      )
    );
  end if;

  select score into v_score_a from public.match_teams where match_id = p_match_id and side = 'A';
  select score into v_score_b from public.match_teams where match_id = p_match_id and side = 'B';

  return jsonb_build_object(
    'player_id', p_player_id,
    'team_side', v_stat.team_side,
    'goals', case when v_field = 'goals' then v_new else v_stat.goals end,
    'assists', case when v_field = 'assists' then v_new else v_stat.assists end,
    'applied', v_applied,
    'score_a', coalesce(v_score_a, 0),
    'score_b', coalesce(v_score_b, 0),
    'team_name', v_team_name
  );
end;
$$;

comment on function public.admin_live_match_event(uuid, uuid, text, integer) is
  'Canlı takipte bir oyuncunun gol veya asistini anında artırır/azaltır; gol takım skorunu da günceller.';

create or replace function public.admin_set_live_score(
  p_match_id uuid,
  p_team_a_score integer,
  p_team_b_score integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_old_scores jsonb;
  v_goals_a integer;
  v_goals_b integer;
begin
  v_admin := public._require_admin();
  perform public.process_roster_deadlines();

  select * into v_match
  from public.matches
  where id = p_match_id and league_id = v_admin.league_id
  for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status not in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then
    raise exception 'Skor girmek için maçın kadro kilidi uygulanmış veya maç başlamış olmalıdır.';
  end if;

  if p_team_a_score is null or p_team_b_score is null
     or p_team_a_score < 0 or p_team_b_score < 0
     or p_team_a_score > 99 or p_team_b_score > 99 then
    raise exception 'Takım skorları 0 ile 99 arasında olmalıdır.';
  end if;

  select jsonb_build_object(
    'A', (select score from public.match_teams where match_id = p_match_id and side = 'A'),
    'B', (select score from public.match_teams where match_id = p_match_id and side = 'B')
  ) into v_old_scores;

  update public.match_teams set score = p_team_a_score, updated_at = now() where match_id = p_match_id and side = 'A';
  update public.match_teams set score = p_team_b_score, updated_at = now() where match_id = p_match_id and side = 'B';

  select coalesce(sum(goals), 0)::integer into v_goals_a
  from public.player_match_stats where match_id = p_match_id and team_side = 'A' and participated;
  select coalesce(sum(goals), 0)::integer into v_goals_b
  from public.player_match_stats where match_id = p_match_id and team_side = 'B' and participated;

  perform public._log_audit(
    v_admin.league_id,
    'match.live_score',
    'match',
    p_match_id,
    v_match.week_number || '. hafta canlı skor güncellendi: ' ||
      p_team_a_score || ' - ' || p_team_b_score,
    jsonb_build_object(
      'old_scores', v_old_scores,
      'new_scores', jsonb_build_object('A', p_team_a_score, 'B', p_team_b_score),
      'goals_a', v_goals_a,
      'goals_b', v_goals_b
    )
  );

  return jsonb_build_object(
    'match_id', p_match_id,
    'score_a', p_team_a_score,
    'score_b', p_team_b_score,
    'goals_a', v_goals_a,
    'goals_b', v_goals_b,
    'goals_match', v_goals_a = p_team_a_score and v_goals_b = p_team_b_score
  );
end;
$$;

comment on function public.admin_set_live_score(uuid, integer, integer) is
  'Canlı takip ekranından haftalık maçın skorunu doğrudan kaydeder.';

revoke all on function public.admin_live_match_event(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.admin_set_live_score(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_live_match_event(uuid, uuid, text, integer) to authenticated, service_role;
grant execute on function public.admin_set_live_score(uuid, integer, integer) to authenticated, service_role;
