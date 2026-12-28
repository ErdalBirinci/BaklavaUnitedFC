-- Baklava United FC — weekly official squads and scores.
-- Admins enter the official Team A / Team B rosters and match score for each week.
-- Active members can read the official lineups and scores from the archive even
-- before fantasy approval; goals/assists remain hidden until the match is approved.

create or replace function public.admin_save_official_lineup(
  p_match_id uuid,
  p_team_a_score integer,
  p_team_b_score integer,
  p_players jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_item jsonb;
  v_player public.players;
  v_existing public.player_match_stats;
  v_player_id uuid;
  v_side text;
  v_goals integer;
  v_assists integer;
  v_side_score integer;
  v_seen uuid[] := array[]::uuid[];
  v_clean jsonb := '[]'::jsonb;
  v_count_a integer := 0;
  v_count_b integer := 0;
  v_goals_a integer := 0;
  v_goals_b integer := 0;
  v_assists_a integer := 0;
  v_assists_b integer := 0;
  v_old_scores jsonb;
  v_old_stats jsonb;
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

  if v_match.status = 'completed' then
    raise exception 'Tamamlanan maçın resmi kadrosu değiştirilemez.';
  end if;
  if v_match.status not in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then
    raise exception 'Resmi kadro girmek için maçın kadro kilidi uygulanmış veya maç başlamış olmalıdır.';
  end if;

  if p_team_a_score is null or p_team_b_score is null or p_team_a_score < 0 or p_team_b_score < 0 or p_team_a_score > 99 or p_team_b_score > 99 then
    raise exception 'Takım skorları 0 ile 99 arasında olmalıdır.';
  end if;
  if p_players is null or jsonb_typeof(p_players) <> 'array' then
    raise exception 'Kadro verisi geçersiz.';
  end if;
  if jsonb_array_length(p_players) = 0 then
    raise exception 'Resmi kadro için en az bir futbolcu seçilmelidir.';
  end if;

  for v_item in select value from jsonb_array_elements(p_players) loop
    if v_item->>'player_id' is null then
      raise exception 'Kadro satırında oyuncu bilgisi eksik.';
    end if;
    v_player_id := (v_item->>'player_id')::uuid;
    if v_player_id = any(v_seen) then
      raise exception 'Aynı oyuncu resmi kadroda yalnızca bir kez yer alabilir.';
    end if;
    v_seen := array_append(v_seen, v_player_id);

    select * into v_player
    from public.players
    where id = v_player_id and league_id = v_admin.league_id;
    if not found then
      raise exception 'Kadroya seçilen oyuncu bu lige ait değil.';
    end if;

    v_side := upper(trim(coalesce(v_item->>'team_side', '')));
    if v_side not in ('A', 'B') then
      raise exception 'Oyuncu takım tarafı A veya B olmalıdır.';
    end if;

    -- Preserve existing official goals/assists only when the player stays on the same
    -- side and those values still fit the new score. New or moved players start at 0.
    select * into v_existing
    from public.player_match_stats
    where match_id = p_match_id and player_id = v_player_id;
    v_side_score := p_team_b_score;
    if v_side = 'A' then
      v_side_score := p_team_a_score;
    end if;
    v_goals := 0;
    v_assists := 0;
    if found and v_existing.team_side = v_side and v_existing.participated then
      if v_existing.goals <= v_side_score and v_existing.assists <= v_side_score then
        v_goals := v_existing.goals;
        v_assists := v_existing.assists;
      end if;
    end if;

    if v_side = 'A' then
      v_count_a := v_count_a + 1;
      v_goals_a := v_goals_a + v_goals;
      v_assists_a := v_assists_a + v_assists;
    else
      v_count_b := v_count_b + 1;
      v_goals_b := v_goals_b + v_goals;
      v_assists_b := v_assists_b + v_assists;
    end if;

    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'player_id', v_player_id,
      'team_side', v_side,
      'goals', v_goals,
      'assists', v_assists
    ));
  end loop;

  if v_count_a = 0 or v_count_b = 0 then
    raise exception 'Her iki takım için de en az bir futbolcu seçilmelidir.';
  end if;

  select jsonb_build_object(
    'A', (select score from public.match_teams where match_id = p_match_id and side = 'A'),
    'B', (select score from public.match_teams where match_id = p_match_id and side = 'B')
  ) into v_old_scores;
  select coalesce(jsonb_agg(to_jsonb(pms) - 'created_at' - 'updated_at' order by pms.player_id), '[]'::jsonb)
  into v_old_stats
  from public.player_match_stats pms
  where pms.match_id = p_match_id;

  update public.match_teams
  set score = p_team_a_score, updated_at = now()
  where match_id = p_match_id and side = 'A';
  update public.match_teams
  set score = p_team_b_score, updated_at = now()
  where match_id = p_match_id and side = 'B';

  delete from public.player_match_stats where match_id = p_match_id;
  delete from public.match_participants where match_id = p_match_id;

  insert into public.match_participants (match_id, player_id, team_side, played)
  select p_match_id, (e->>'player_id')::uuid, e->>'team_side', true
  from jsonb_array_elements(v_clean) as e;

  insert into public.player_match_stats (match_id, player_id, team_side, participated, goals, assists)
  select p_match_id, (e->>'player_id')::uuid, e->>'team_side', true,
         (e->>'goals')::integer, (e->>'assists')::integer
  from jsonb_array_elements(v_clean) as e;

  update public.matches
  set status = 'stats_pending',
      stats_submitted_at = null,
      stats_submitted_by = null,
      updated_at = now()
  where id = p_match_id;

  perform public._log_audit(
    v_admin.league_id,
    'match.official_lineup_saved',
    'match',
    p_match_id,
    v_match.week_number || '. hafta resmi kadrosu ve skoru kaydedildi.',
    jsonb_build_object(
      'old_scores', v_old_scores,
      'new_scores', jsonb_build_object('A', p_team_a_score, 'B', p_team_b_score),
      'old_stats', v_old_stats,
      'new_lineup', v_clean,
      'team_a_count', v_count_a,
      'team_b_count', v_count_b
    )
  );

  return jsonb_build_object(
    'match_id', p_match_id,
    'status', 'stats_pending',
    'team_a_count', v_count_a,
    'team_b_count', v_count_b,
    'score_a', p_team_a_score,
    'score_b', p_team_b_score,
    'goals_a', v_goals_a,
    'goals_b', v_goals_b,
    'goals_match', v_goals_a = p_team_a_score and v_goals_b = p_team_b_score
  );
end;
$$;

comment on function public.admin_save_official_lineup(uuid, integer, integer, jsonb) is
  'Haftalık resmi A/B kadrolarını ve maç skorunu kaydeder; gol/asistleri aynı takımda kalan oyuncular için korur.';

create or replace function public.get_official_week_squads()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_member public.profiles;
  v_weeks jsonb;
begin
  v_member := public._require_member();

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'match_id', m.id,
      'week_number', m.week_number,
      'match_date', m.match_date,
      'status', m.status,
      'notes', m.notes,
      'team_a', jsonb_build_object('name', ta.name, 'score', ta.score),
      'team_b', jsonb_build_object('name', tb.name, 'score', tb.score),
      'lineup_a', coalesce((
        select jsonb_agg(jsonb_build_object(
          'player_id', pl.id,
          'full_name', pl.full_name,
          'short_name', pl.short_name,
          'jersey_number', pl.jersey_number,
          'position', pl.position
        ) order by pl.jersey_number nulls last, pl.full_name)
        from public.player_match_stats pms
        join public.players pl on pl.id = pms.player_id
        where pms.match_id = m.id and pms.team_side = 'A' and pms.participated
      ), '[]'::jsonb),
      'lineup_b', coalesce((
        select jsonb_agg(jsonb_build_object(
          'player_id', pl.id,
          'full_name', pl.full_name,
          'short_name', pl.short_name,
          'jersey_number', pl.jersey_number,
          'position', pl.position
        ) order by pl.jersey_number nulls last, pl.full_name)
        from public.player_match_stats pms
        join public.players pl on pl.id = pms.player_id
        where pms.match_id = m.id and pms.team_side = 'B' and pms.participated
      ), '[]'::jsonb)
    )
    order by m.match_date desc, m.week_number desc
  ), '[]'::jsonb)
  into v_weeks
  from public.matches m
  join public.match_teams ta on ta.match_id = m.id and ta.side = 'A'
  join public.match_teams tb on tb.match_id = m.id and tb.side = 'B'
  where m.league_id = v_member.league_id;

  return jsonb_build_object('weeks', v_weeks);
end;
$$;

comment on function public.get_official_week_squads() is
  'Aktif üyelere haftalık resmi kadroları ve skorları döndürür; gol/asist gizliliğini korur.';

revoke all on function public.admin_save_official_lineup(uuid, integer, integer, jsonb) from public, anon, authenticated;
revoke all on function public.get_official_week_squads() from public, anon, authenticated;
grant execute on function public.admin_save_official_lineup(uuid, integer, integer, jsonb) to authenticated, service_role;
grant execute on function public.get_official_week_squads() to authenticated, service_role;
