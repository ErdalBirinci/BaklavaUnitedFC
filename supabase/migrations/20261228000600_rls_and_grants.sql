-- Baklava United FC — Row Level Security, privileges, storage bucket and realtime publication

alter table public.leagues enable row level security;
alter table public.seasons enable row level security;
alter table public.players enable row level security;
alter table public.profiles enable row level security;
alter table public.league_members enable row level security;
alter table public.invitations enable row level security;
alter table public.matches enable row level security;
alter table public.match_teams enable row level security;
alter table public.match_participants enable row level security;
alter table public.player_match_stats enable row level security;
alter table public.fantasy_teams enable row level security;
alter table public.fantasy_picks enable row level security;
alter table public.fantasy_team_snapshots enable row level security;
alter table public.scoring_rules enable row level security;
alter table public.fantasy_score_calculations enable row level security;
alter table public.fantasy_player_scores enable row level security;
alter table public.weekly_awards enable row level security;
alter table public.notifications enable row level security;
alter table public.push_tokens enable row level security;
alter table public.audit_logs enable row level security;
alter table public.league_settings enable row level security;

-- League reference data ------------------------------------------------------
create policy leagues_select on public.leagues for select to authenticated
  using (public.is_active_member() and id = public.current_league_id());

create policy seasons_select on public.seasons for select to authenticated
  using (public.is_active_member() and league_id = public.current_league_id());

create policy players_select on public.players for select to authenticated
  using (public.is_active_member() and league_id = public.current_league_id());

create policy scoring_rules_select on public.scoring_rules for select to authenticated
  using (public.is_active_member() and league_id = public.current_league_id());

create policy league_settings_select on public.league_settings for select to authenticated
  using (public.is_active_member() and league_id = public.current_league_id());

-- Profiles and membership ----------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = public.current_user_id()
    or (public.is_active_member() and league_id = public.current_league_id())
  );

create policy league_members_select on public.league_members for select to authenticated
  using (public.is_active_member() and league_id = public.current_league_id());

create policy invitations_admin_select on public.invitations for select to authenticated
  using (public.is_admin() and league_id = public.current_league_id());

-- Matches --------------------------------------------------------------------
create policy matches_select on public.matches for select to authenticated
  using (public.is_active_member() and league_id = public.current_league_id());

create policy match_teams_select on public.match_teams for select to authenticated
  using (
    public.is_active_member()
    and exists (
      select 1 from public.matches m
      where m.id = match_teams.match_id and m.league_id = public.current_league_id()
    )
  );

-- Official participation and statistics are visible to members only after approval.
create policy match_participants_select on public.match_participants for select to authenticated
  using (
    (public.is_admin() and exists (
      select 1 from public.matches m where m.id = match_participants.match_id and m.league_id = public.current_league_id()
    ))
    or (public.is_active_member() and exists (
      select 1 from public.matches m
      where m.id = match_participants.match_id
        and m.league_id = public.current_league_id()
        and m.status = 'completed'
    ))
  );

create policy player_match_stats_select on public.player_match_stats for select to authenticated
  using (
    (public.is_admin() and exists (
      select 1 from public.matches m where m.id = player_match_stats.match_id and m.league_id = public.current_league_id()
    ))
    or (public.is_active_member() and exists (
      select 1 from public.matches m
      where m.id = player_match_stats.match_id
        and m.league_id = public.current_league_id()
        and m.status = 'completed'
    ))
  );

-- Fantasy teams: before the lock a manager can only read their own team.
create policy fantasy_teams_select on public.fantasy_teams for select to authenticated
  using (
    user_id = public.current_user_id()
    or (public.is_admin() and league_id = public.current_league_id())
  );

create policy fantasy_picks_select on public.fantasy_picks for select to authenticated
  using (
    exists (
      select 1 from public.fantasy_teams ft
      where ft.id = fantasy_picks.fantasy_team_id
        and (
          ft.user_id = public.current_user_id()
          or (public.is_admin() and ft.league_id = public.current_league_id())
        )
    )
  );

-- Snapshots of complete teams become readable to league members only after the
-- official lock. Re-opening the window sets match.status back to 'scheduled',
-- which hides these snapshots again until the next lock.
create policy fantasy_team_snapshots_select on public.fantasy_team_snapshots for select to authenticated
  using (
    user_id = public.current_user_id()
    or (public.is_admin() and league_id = public.current_league_id())
    or (
      public.is_active_member()
      and is_complete
      and league_id = public.current_league_id()
      and exists (
        select 1 from public.matches m
        where m.id = fantasy_team_snapshots.match_id
          and m.league_id = public.current_league_id()
          and m.status in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed', 'postponed', 'cancelled')
          and m.roster_deadline <= now()
      )
    )
  );

-- Scoring results ------------------------------------------------------------
create policy scoring_calculations_select on public.fantasy_score_calculations for select to authenticated
  using (
    (public.is_active_member() and status = 'published' and league_id = public.current_league_id())
    or (public.is_admin() and league_id = public.current_league_id())
  );

create policy fantasy_player_scores_select on public.fantasy_player_scores for select to authenticated
  using (
    (public.is_admin() and league_id = public.current_league_id())
    or (
      public.is_active_member()
      and league_id = public.current_league_id()
      and exists (
        select 1 from public.fantasy_score_calculations c
        where c.id = fantasy_player_scores.calculation_id and c.status = 'published'
      )
    )
  );

create policy weekly_awards_select on public.weekly_awards for select to authenticated
  using (
    (public.is_admin() and league_id = public.current_league_id())
    or (
      public.is_active_member()
      and league_id = public.current_league_id()
      and exists (
        select 1 from public.matches m where m.id = weekly_awards.match_id and m.status = 'completed'
      )
    )
  );

-- Notifications, push tokens, audit ------------------------------------------
create policy notifications_select on public.notifications for select to authenticated
  using (
    user_id = public.current_user_id()
    or (public.is_admin() and league_id = public.current_league_id())
  );

create policy push_tokens_select on public.push_tokens for select to authenticated
  using (user_id = public.current_user_id());

create policy audit_logs_admin_select on public.audit_logs for select to authenticated
  using (public.is_admin() and league_id = public.current_league_id());

-- ---------------------------------------------------------------------------
-- Table privileges: clients only get SELECT. All writes go through authorized RPCs.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.leagues, public.seasons, public.players, public.profiles, public.league_members,
  public.invitations, public.matches, public.match_teams, public.match_participants, public.player_match_stats,
  public.fantasy_teams, public.fantasy_picks, public.fantasy_team_snapshots, public.scoring_rules,
  public.fantasy_score_calculations, public.fantasy_player_scores, public.weekly_awards,
  public.notifications, public.push_tokens, public.audit_logs, public.league_settings,
  public.v_weekly_leaderboard, public.v_season_leaderboard, public.v_player_match_fantasy,
  public.v_player_season_stats, public.v_player_selection_stats, public.v_revealed_fantasy_teams
to authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant usage on schema public to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function public.current_user_id() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.current_league_id() to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.get_server_time() to authenticated;
grant execute on function public.get_home_dashboard() to authenticated;

grant execute on function public.redeem_invitation(text, text) to authenticated;
grant execute on function public.update_my_profile(text, text) to authenticated;
grant execute on function public.deactivate_my_account(text) to authenticated;
grant execute on function public.register_push_token(text, text, text) to authenticated;
grant execute on function public.deactivate_push_token(text) to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
grant execute on function public.save_fantasy_team(uuid, uuid[], uuid, boolean) to authenticated;
grant execute on function public.process_roster_deadlines() to authenticated;

grant execute on function public.admin_create_invitation(uuid, text, text, integer) to authenticated;
grant execute on function public.admin_revoke_invitation(uuid) to authenticated;
grant execute on function public.admin_set_member_role(uuid, text) to authenticated;
grant execute on function public.admin_set_member_active(uuid, boolean) to authenticated;
grant execute on function public.admin_upsert_player(uuid, text, text, integer, text, text, text, boolean) to authenticated;
grant execute on function public.admin_create_match(uuid, integer, timestamptz, text, text, text) to authenticated;
grant execute on function public.admin_update_match(uuid, integer, timestamptz, text, text, text) to authenticated;
grant execute on function public.admin_set_match_status(uuid, text, text) to authenticated;
grant execute on function public.admin_save_match_stats(uuid, integer, integer, jsonb, boolean) to authenticated;
grant execute on function public.admin_approve_match(uuid, text) to authenticated;
grant execute on function public.admin_recalculate_match(uuid) to authenticated;
grant execute on function public.admin_reopen_roster(uuid, timestamptz, text) to authenticated;
grant execute on function public.admin_upsert_season(uuid, text, date, date, boolean) to authenticated;
grant execute on function public.admin_set_active_season(uuid) to authenticated;
grant execute on function public.admin_update_league_settings(text, text, boolean) to authenticated;
grant execute on function public.admin_send_notification(text, text, uuid, text) to authenticated;

-- One-time bootstrap is executable only with the server-side service role key.
revoke all on function public.bootstrap_initial_admin(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.bootstrap_initial_admin(uuid, uuid, text, uuid) to service_role;

grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Storage bucket for profile photos (public read, owner-only writes)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects for select
  using (bucket_id = 'avatars');

drop policy if exists "avatars_user_insert" on storage.objects;
create policy "avatars_user_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.current_user_id()::text);

drop policy if exists "avatars_user_update" on storage.objects;
create policy "avatars_user_update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.current_user_id()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.current_user_id()::text);

drop policy if exists "avatars_user_delete" on storage.objects;
create policy "avatars_user_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.current_user_id()::text);

-- ---------------------------------------------------------------------------
-- Realtime: clients may subscribe to matches and their own notifications.
-- Realtime enforces the same RLS policies as normal queries.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'matches'
    ) then
      alter publication supabase_realtime add table public.matches;
    end if;
  end if;
end;
$$;
