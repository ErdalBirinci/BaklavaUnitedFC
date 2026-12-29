-- Baklava United FC — squad autosave, quick captain change and 1-hour deadline reminder.
--
-- 1) process_roster_deadlines keeps the 24-hour reminder and adds a 1-hour reminder.
-- 2) autosave_fantasy_team saves draft selections without downgrading a submitted team.
-- 3) set_fantasy_captain changes only the captain before the roster deadline.

create or replace function public.autosave_fantasy_team(
  p_match_id uuid,
  p_player_ids uuid[],
  p_captain_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_match public.matches;
  v_team public.fantasy_teams;
  v_ids uuid[] := coalesce(p_player_ids, array[]::uuid[]);
  v_count integer;
  v_status text;
begin
  v_profile := public._require_member();

  select * into v_match from public.matches where id = p_match_id and league_id = v_profile.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.' using errcode = 'P0002';
  end if;
  if v_match.status <> 'scheduled' then
    raise exception 'Kadro kilidi kapandı. Bu hafta için değişiklik yapılamaz.';
  end if;
  if now() >= v_match.roster_deadline then
    raise exception 'Kadro kilidi kapandı. Bu hafta için değişiklik yapılamaz.';
  end if;

  v_count := cardinality(v_ids);
  if v_count < 1 then
    raise exception 'Otomatik kayıt için en az bir futbolcu seçmelisiniz.';
  end if;
  if v_count > 7 then
    raise exception 'Kadroya en fazla 7 futbolcu seçilebilir.';
  end if;
  if (select count(distinct x) from unnest(v_ids) as x) <> v_count then
    raise exception 'Aynı futbolcu kadroda birden fazla kez seçilemez.';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x
    where not exists (
      select 1 from public.players p
      where p.id = x and p.league_id = v_profile.league_id and p.is_active
    )
  ) then
    raise exception 'Seçilen futbolculardan biri bu ligde aktif değil.';
  end if;
  if p_captain_id is not null and not (p_captain_id = any(v_ids)) then
    raise exception 'Kaptan kadrodaki futbolculardan biri olmalıdır.';
  end if;

  select * into v_team from public.fantasy_teams where match_id = p_match_id and user_id = v_profile.id for update;
  if found and v_team.status in ('locked', 'incomplete') then
    raise exception 'Kadro kilitlendiği için değiştirilemez.';
  end if;

  -- An already submitted squad stays submitted while the user edits before the deadline.
  v_status := case when found and v_team.status = 'submitted' then 'submitted' else 'draft' end;

  if not found then
    insert into public.fantasy_teams (league_id, season_id, match_id, user_id, status, submitted_at)
    values (v_profile.league_id, v_match.season_id, p_match_id, v_profile.id, v_status, null)
    returning * into v_team;
  else
    update public.fantasy_teams
    set status = v_status,
        submitted_at = case when v_status = 'submitted' then v_team.submitted_at else null end,
        updated_at = now()
    where id = v_team.id
    returning * into v_team;
  end if;

  delete from public.fantasy_picks where fantasy_team_id = v_team.id;
  insert into public.fantasy_picks (fantasy_team_id, player_id, is_captain, pick_order)
  select v_team.id, x.player_id, (x.player_id = p_captain_id), (x.ord - 1)::int
  from unnest(v_ids) with ordinality as x(player_id, ord);

  return jsonb_build_object(
    'team_id', v_team.id,
    'status', v_team.status,
    'pick_count', v_count,
    'captain_id', p_captain_id,
    'autosaved', true
  );
end;
$$;

revoke all on function public.autosave_fantasy_team(uuid, uuid[], uuid) from public, anon;
grant execute on function public.autosave_fantasy_team(uuid, uuid[], uuid) to authenticated, service_role;

create or replace function public.set_fantasy_captain(
  p_match_id uuid,
  p_player_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_match public.matches;
  v_team public.fantasy_teams;
begin
  v_profile := public._require_member();

  select * into v_match from public.matches where id = p_match_id and league_id = v_profile.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.' using errcode = 'P0002';
  end if;
  if v_match.status <> 'scheduled' then
    raise exception 'Kadro kilidi kapandı. Bu hafta için değişiklik yapılamaz.';
  end if;
  if now() >= v_match.roster_deadline then
    raise exception 'Kadro kilidi kapandı. Bu hafta için değişiklik yapılamaz.';
  end if;

  select * into v_team from public.fantasy_teams where match_id = p_match_id and user_id = v_profile.id for update;
  if not found then
    raise exception 'Kaptan değiştirmek için önce kadro oluşturmalısınız.';
  end if;
  if v_team.status in ('locked', 'incomplete') then
    raise exception 'Kadro kilitlendiği için değiştirilemez.';
  end if;
  if not exists (
    select 1 from public.fantasy_picks where fantasy_team_id = v_team.id and player_id = p_player_id
  ) then
    raise exception 'Kaptan kadrodaki futbolculardan biri olmalıdır.';
  end if;

  -- Clear the old captain first so the single-captain unique index never sees two captains.
  update public.fantasy_picks
  set is_captain = false
  where fantasy_team_id = v_team.id and is_captain = true;

  update public.fantasy_picks
  set is_captain = true
  where fantasy_team_id = v_team.id and player_id = p_player_id;

  update public.fantasy_teams set updated_at = now() where id = v_team.id;

  return jsonb_build_object('team_id', v_team.id, 'captain_id', p_player_id, 'status', v_team.status);
end;
$$;

revoke all on function public.set_fantasy_captain(uuid, uuid) from public, anon;
grant execute on function public.set_fantasy_captain(uuid, uuid) to authenticated, service_role;

create or replace function public.process_roster_deadlines()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_team public.fantasy_teams;
  v_pick_count integer;
  v_captain_count integer;
  v_all_valid boolean;
  v_complete boolean;
  v_version integer;
  v_picks jsonb;
  v_captain uuid;
  v_locked integer := 0;
  v_reminded integer := 0;
begin
  -- 24-hour reminders for matches whose roster window is still open.
  for v_match in
    select * from public.matches
    where status = 'scheduled'
      and now() >= roster_deadline - interval '24 hours'
      and now() < roster_deadline - interval '1 hour'
    order by match_date
  loop
    perform public._notify_league(
      v_match.league_id,
      v_match.id,
      'deadline_reminder',
      'Kadro Kilidine Son 24 Saat',
      'Kadro kilidine son 24 saat! Takımını tamamla ve kaptanını seç.',
      jsonb_build_object('match_id', v_match.id, 'screen', 'team'),
      'deadline_24h:' || v_match.id::text
    );
    v_reminded := v_reminded + 1;
  end loop;

  -- 1-hour reminder for the same deadline.
  for v_match in
    select * from public.matches
    where status = 'scheduled'
      and now() >= roster_deadline - interval '1 hour'
      and now() < roster_deadline
    order by match_date
  loop
    perform public._notify_league(
      v_match.league_id,
      v_match.id,
      'deadline_reminder',
      'Kadro Kilidine Son 1 Saat',
      'Kadro kilidine son 1 saat! Kadronu tamamlamayı unutma.',
      jsonb_build_object('match_id', v_match.id, 'screen', 'team'),
      'deadline_1h:' || v_match.id::text
    );
    v_reminded := v_reminded + 1;
  end loop;

  -- Lock every scheduled match whose deadline has passed.
  for v_match in
    select * from public.matches
    where status = 'scheduled'
      and roster_deadline <= now()
    order by match_date
    for update skip locked
  loop
    update public.matches
    set status = 'rosters_locked', updated_at = now()
    where id = v_match.id;

    for v_team in
      select * from public.fantasy_teams where match_id = v_match.id for update
    loop
      select
        count(*),
        count(*) filter (where fp.is_captain),
        coalesce(bool_and(exists (
          select 1 from public.players p
          where p.id = fp.player_id and p.league_id = v_team.league_id
        )), false)
      into v_pick_count, v_captain_count, v_all_valid
      from public.fantasy_picks fp
      where fp.fantasy_team_id = v_team.id;

      v_complete := (v_team.status = 'submitted') and v_pick_count = 7 and v_captain_count = 1 and v_all_valid;

      select coalesce(jsonb_agg(jsonb_build_object(
        'player_id', fp.player_id,
        'is_captain', fp.is_captain,
        'pick_order', fp.pick_order
      ) order by fp.pick_order), '[]'::jsonb)
      into v_picks
      from public.fantasy_picks fp
      where fp.fantasy_team_id = v_team.id;

      select fp.player_id into v_captain
      from public.fantasy_picks fp
      where fp.fantasy_team_id = v_team.id and fp.is_captain
      limit 1;

      select coalesce(max(version), 0) + 1 into v_version
      from public.fantasy_team_snapshots
      where fantasy_team_id = v_team.id;

      insert into public.fantasy_team_snapshots (
        fantasy_team_id, league_id, season_id, match_id, user_id, version, picks, captain_player_id, is_complete, snapshot_at
      ) values (
        v_team.id, v_team.league_id, v_team.season_id, v_team.match_id, v_team.user_id, v_version, v_picks, v_captain, v_complete, now()
      );

      update public.fantasy_teams
      set status = case when v_complete then 'locked' else 'incomplete' end,
          locked_at = now(),
          updated_at = now()
      where id = v_team.id;
    end loop;

    perform public._notify_league(
      v_match.league_id,
      v_match.id,
      'roster_locked',
      'Kadro Kilitlendi',
      'Kadro kilitlendi. Artık rakiplerinin seçimlerini görebilirsin.',
      jsonb_build_object('match_id', v_match.id, 'screen', 'teams'),
      'roster_locked:' || v_match.id::text
    );

    perform public._log_audit(
      v_match.league_id,
      'roster.locked',
      'match',
      v_match.id,
      v_match.week_number || '. hafta kadro kilidi otomatik olarak uygulandı.',
      jsonb_build_object('deadline', v_match.roster_deadline, 'locked_at', now())
    );

    v_locked := v_locked + 1;
  end loop;

  return jsonb_build_object('locked_matches', v_locked, 'reminded_matches', v_reminded, 'server_time', now());
end;
$$;
