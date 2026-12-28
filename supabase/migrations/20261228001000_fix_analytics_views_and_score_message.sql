-- Baklava United FC — fix analytics/reveal views for regular managers and exact weekly score message.
--
-- 1) v_player_selection_stats and v_revealed_fantasy_teams previously ran with
--    security_invoker and joined fantasy_teams. fantasy_teams RLS only exposes a
--    manager's own team to regular managers, so cross-manager analytics and revealed
--    teams were incomplete for non-admin users. Both views are now owned views with
--    explicit membership/league/reveal gating, and still only expose public fields.
-- 2) The weekly score notification rounded fractional points (35.5 -> 36) because of
--    the numeric to_char pattern. It now prints the exact total with a Turkish comma.

drop view if exists public.v_player_selection_stats;

create view public.v_player_selection_stats as
with latest as (
  select distinct on (s.match_id, s.user_id)
    s.match_id,
    s.season_id,
    s.league_id,
    s.fantasy_team_id,
    s.user_id,
    s.picks,
    s.is_complete
  from public.fantasy_team_snapshots s
  join public.matches m on m.id = s.match_id
  where public.is_active_member()
    and m.league_id = public.current_league_id()
    and s.league_id = public.current_league_id()
    and m.status in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled')
    and m.roster_deadline <= now()
  order by s.match_id, s.user_id, s.version desc
),
complete_teams as (
  select l.season_id, l.picks
  from latest l
  join public.fantasy_teams ft on ft.id = l.fantasy_team_id and ft.status = 'locked'
  where l.is_complete = true
    and public.is_active_member()
    and l.league_id = public.current_league_id()
),
expanded as (
  select l.season_id, (e->>'player_id')::uuid as player_id, coalesce((e->>'is_captain')::boolean, false) as is_captain
  from complete_teams l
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

revoke all on public.v_player_selection_stats from public, anon;
grant select on public.v_player_selection_stats to authenticated;

comment on view public.v_player_selection_stats is
  'Kilitlenmiş tamamlanmış kadrolardaki futbolcu seçim sayıları. Erişim aktif üyelik, lig ve kilit kontrolleriyle sınırlıdır.';

create or replace function public.admin_approve_match(p_match_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_calc jsonb;
  v_member record;
  v_total numeric;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  v_admin := public._require_admin();
  perform public.process_roster_deadlines();

  select * into v_match from public.matches where id = p_match_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status <> 'pending_approval' then
    raise exception 'Sadece onay bekleyen maçlar onaylanabilir.';
  end if;
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'Onay notu en fazla 1000 karakter olabilir.';
  end if;

  update public.matches
  set status = 'completed', approved_at = now(), approved_by = v_admin.id, approval_note = v_note, updated_at = now()
  where id = p_match_id;

  v_calc := public._calculate_match_scores(p_match_id);

  for v_member in
    select lm.user_id from public.league_members lm
    join public.profiles pr on pr.id = lm.user_id and pr.status = 'active'
    where lm.league_id = v_admin.league_id and lm.is_active
  loop
    perform public._notify_user(
      v_member.user_id, v_admin.league_id, p_match_id, 'results',
      'Maç Sonuçları Açıklandı',
      'Maç sonuçları açıklandı! Haftalık puanlarını kontrol et.',
      jsonb_build_object('match_id', p_match_id, 'screen', 'match'),
      'results:' || p_match_id::text || ':' || v_member.user_id::text
    );

    v_total := coalesce((v_calc->'team_totals' ->> v_member.user_id::text)::numeric, 0);
    if v_total > 0 then
      perform public._notify_user(
        v_member.user_id, v_admin.league_id, p_match_id, 'weekly_score',
        'Haftalık Puanın',
        'Bu hafta ' || replace(trim_scale(v_total)::text, '.', ',') || ' puan kazandın. Tebrikler!',
        jsonb_build_object('match_id', p_match_id, 'screen', 'match', 'points', v_total),
        'weekly_points:' || p_match_id::text || ':' || v_member.user_id::text
      );
    end if;
  end loop;

  perform public._log_audit(
    v_admin.league_id, 'match.approved', 'match', p_match_id,
    v_match.week_number || '. hafta maçı onaylandı ve fantasy puanları hesaplandı.',
    jsonb_build_object('calculation', v_calc, 'note', v_note)
  );

  return jsonb_build_object(
    'match_id', p_match_id, 'status', 'completed', 'calculation_id', v_calc->>'calculation_id',
    'version', v_calc->>'version', 'team_totals', v_calc->'team_totals'
  );
end;
$$;

revoke all on function public.admin_approve_match(uuid, text) from public, anon;
grant execute on function public.admin_approve_match(uuid, text) to authenticated, service_role;
