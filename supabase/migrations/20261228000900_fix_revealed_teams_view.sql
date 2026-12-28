-- Baklava United FC — fix revealed teams visibility after roster lock.
--
-- The previous view used security_invoker = true and joined fantasy_teams, whose
-- RLS only lets a manager read their own team (or an admin to read all teams).
-- As a result, regular managers could only see their own team in the revealed list.
--
-- This view is intentionally security definer (owner privileges) so it can read
-- complete locked snapshots across the league, but it enforces its own gate:
--   * caller must be an active member of the current league,
--   * match must belong to the caller's league,
--   * match must be past roster lock and in a revealed status,
--   * only the latest snapshot per manager is considered,
--   * only complete snapshots of teams whose current status is locked are returned,
--   * only public fields (manager display name/avatar and picks) are exposed.
-- Before the lock, no rows are returned.

drop view if exists public.v_revealed_fantasy_teams;

create view public.v_revealed_fantasy_teams as
with latest as (
  select distinct on (s.match_id, s.user_id)
    s.id as snapshot_id,
    s.match_id,
    s.season_id,
    s.league_id,
    s.user_id,
    s.fantasy_team_id,
    s.version,
    s.picks,
    s.captain_player_id,
    s.snapshot_at,
    s.is_complete
  from public.fantasy_team_snapshots s
  join public.matches m on m.id = s.match_id
  where public.is_active_member()
    and m.league_id = public.current_league_id()
    and s.league_id = public.current_league_id()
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
join public.profiles pr on pr.id = l.user_id
join public.fantasy_teams ft on ft.id = l.fantasy_team_id and ft.status = 'locked'
where public.is_active_member()
  and l.league_id = public.current_league_id()
  and l.is_complete = true;

revoke all on public.v_revealed_fantasy_teams from public, anon;
grant select on public.v_revealed_fantasy_teams to authenticated;

comment on view public.v_revealed_fantasy_teams is
  'Kilit sonrası tamamlanmış kadroları gösterir. Erişim görünüm içinde aktif üyelik, lig, durum ve kilit süresi kontrolleriyle sınırlandırılmıştır.';
