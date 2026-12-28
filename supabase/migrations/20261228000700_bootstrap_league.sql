-- Baklava United FC — baseline production data
-- One private league, one active season, default official scoring rule and 25 player slots.
-- The administrator renames the 25 slots to real football players from the Yönetim Paneli.

do $$
declare
  v_league_id uuid;
  v_season_id uuid;
  v_gs integer;
begin
  if exists (select 1 from public.leagues where slug = 'baklava-united-fc') then
    return;
  end if;

  insert into public.leagues (name, slug, description, is_active)
  values ('Baklava United FC', 'baklava-united-fc', 'Bir Takım. Yedi Seçim. Tek Şampiyon.', true)
  returning id into v_league_id;

  insert into public.league_settings (league_id, timezone, roster_lock_weekday, roster_lock_time, squad_size, max_members, notifications_enabled)
  values (v_league_id, 'Europe/Helsinki', 4, '15:00', 7, 25, true);

  insert into public.seasons (league_id, name, starts_on, ends_on, is_active)
  values (v_league_id, '2026-2027 Sezonu', date '2026-08-01', date '2027-06-30', true)
  returning id into v_season_id;

  insert into public.scoring_rules (league_id, season_id, winning_team_bonus, goal_points, assist_points, captain_multiplier, is_active)
  values (v_league_id, v_season_id, 4, 3, 2, 1.5, true);

  for v_gs in 1..25 loop
    insert into public.players (league_id, full_name, short_name, jersey_number, position, bio, is_active)
    values (
      v_league_id,
      'Oyuncu ' || lpad(v_gs::text, 2, '0'),
      'Oyuncu ' || lpad(v_gs::text, 2, '0'),
      v_gs,
      case when v_gs <= 3 then 'GK' when v_gs <= 10 then 'DEF' when v_gs <= 18 then 'MID' else 'FWD' end,
      'Gerçek adı yönetici tarafından güncellenecek futbolcu kaydı.',
      true
    );
  end loop;
end;
$$;
