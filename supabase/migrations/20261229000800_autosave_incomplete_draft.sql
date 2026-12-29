-- Baklava United FC — autosave must not keep an incomplete squad marked as submitted.
--
-- If a manager removes a player from an already submitted squad, autosave stores the
-- remaining picks as a draft. The team returns to submitted only after the manager
-- confirms a complete squad (7 players + captain) again. A complete squad still keeps
-- its submitted status while autosave changes the captain or reorders picks.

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
  v_complete boolean;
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

  -- A submitted squad stays submitted only while it is still complete (7 players + captain).
  v_complete := v_count = 7 and p_captain_id is not null;
  v_status := case when found and v_team.status = 'submitted' and v_complete then 'submitted' else 'draft' end;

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
