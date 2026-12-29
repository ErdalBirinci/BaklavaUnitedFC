-- Baklava United FC — remove legacy invitation system.
-- The app uses phone-free code login (public.login_codes); invitations are no longer used.

drop function if exists public.redeem_invitation(text, text);
drop function if exists public.admin_create_invitation(uuid, text, text, integer);
drop function if exists public.admin_revoke_invitation(uuid);
drop function if exists public._generate_invitation_code();

drop table if exists public.invitations cascade;

-- Keep functions that referenced the invitations table working after the drop.
create or replace function public.bootstrap_initial_admin(
  p_user_id uuid,
  p_league_id uuid,
  p_full_name text,
  p_player_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_name text := trim(coalesce(p_full_name, ''));
  v_player public.players;
begin
  if exists (
    select 1 from public.profiles where league_id = p_league_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'Bu ligde zaten aktif bir yönetici var. Başlangıç kurulumu yalnızca bir kez çalıştırılabilir.';
  end if;
  if not exists (select 1 from public.leagues where id = p_league_id) then
    raise exception 'Lig bulunamadı.';
  end if;
  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Kullanıcı profili bulunamadı. Önce Auth kullanıcısını oluşturun.';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Ad soyad 2 ile 60 karakter arasında olmalıdır.';
  end if;

  if p_player_id is null then
    select * into v_player from public.players
    where league_id = p_league_id and is_active and not exists (select 1 from public.profiles pr where pr.player_id = players.id)
    order by jersey_number nulls last, created_at
    limit 1;
  else
    select * into v_player from public.players where id = p_player_id and league_id = p_league_id;
    if found and exists (select 1 from public.profiles pr where pr.player_id = p_player_id and pr.id <> p_user_id) then
      raise exception 'Seçilen futbolcu başka bir hesapla eşleşmiş.';
    end if;
  end if;
  if not found then
    raise exception 'Atanabilecek uygun bir futbolcu bulunamadı.';
  end if;

  insert into public.league_members (league_id, user_id, role, is_active)
  values (p_league_id, p_user_id, 'admin', true)
  on conflict (league_id, user_id) do update set role = 'admin', is_active = true, updated_at = now();

  update public.profiles
  set league_id = p_league_id, player_id = v_player.id, full_name = v_name, role = 'admin', status = 'active', updated_at = now()
  where id = p_user_id;

  insert into public.audit_logs (league_id, actor_user_id, action, entity_type, entity_id, summary, details)
  values (p_league_id, null, 'league.bootstrapped', 'profile', p_user_id, 'İlk yönetici hesabı oluşturuldu.',
          jsonb_build_object('user_id', p_user_id, 'player_id', v_player.id, 'full_name', v_name));

  return jsonb_build_object('user_id', p_user_id, 'league_id', p_league_id, 'player_id', v_player.id, 'role', 'admin', 'full_name', v_name);
end;
$$;

create or replace function public.delete_my_account(p_code text, p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_profile public.profiles;
  v_uid uuid;
  v_league_id uuid;
  v_email text;
  v_full_name text;
  v_role text;
  v_team_count integer := 0;
  v_snapshot_count integer := 0;
  v_score_count integer := 0;
  v_notification_count integer := 0;
  v_token_count integer := 0;
  v_calculation_count integer := 0;
  v_award_count integer := 0;
  v_avatar_count integer := 0;
  v_audit_count integer := 0;
  v_login_code_count integer := 0;
begin
  v_profile := public._validate_account_deletion(p_code, p_confirmation);
  v_uid := v_profile.id;
  v_league_id := v_profile.league_id;
  v_email := lower(coalesce(v_profile.email, ''));
  v_full_name := coalesce(v_profile.full_name, '');
  v_role := v_profile.role;

  select count(*) into v_team_count from public.fantasy_teams where user_id = v_uid;
  select count(*) into v_snapshot_count from public.fantasy_team_snapshots where user_id = v_uid;
  select count(*) into v_score_count from public.fantasy_player_scores where user_id = v_uid;
  select count(*) into v_notification_count from public.notifications where user_id = v_uid;
  select count(*) into v_token_count from public.push_tokens where user_id = v_uid;

  -- Remove the user's entry from every stored calculation (published and superseded).
  -- Manager names and picks live inside the breakdown JSON; both must be scrubbed.
  -- This intentionally edits historical versions in place for privacy; source_hash is
  -- left unchanged so a future official recalculation publishes a fresh clean version.
  update public.fantasy_score_calculations c
  set team_totals = case when jsonb_typeof(c.team_totals) = 'object' then c.team_totals - v_uid::text else '{}'::jsonb end,
      breakdown = case
        when jsonb_typeof(c.breakdown -> 'teams') = 'array' then
          jsonb_set(
            c.breakdown,
            '{teams}',
            coalesce((
              select jsonb_agg(t)
              from jsonb_array_elements(c.breakdown -> 'teams') as t
              where t ->> 'user_id' is distinct from v_uid::text
            ), '[]'::jsonb),
            false
          )
        else c.breakdown
      end
  where c.league_id = v_league_id
    and (
      (jsonb_typeof(c.team_totals) = 'object' and c.team_totals ? v_uid::text)
      or (
        jsonb_typeof(c.breakdown -> 'teams') = 'array'
        and exists (
          select 1 from jsonb_array_elements(c.breakdown -> 'teams') as t
          where t ->> 'user_id' = v_uid::text
        )
      )
    );
  get diagnostics v_calculation_count = row_count;

  -- Manager-specific awards contain the manager name and user id in details.
  delete from public.weekly_awards where user_id = v_uid;
  get diagnostics v_award_count = row_count;

  -- Avatar object metadata. The app also removes avatar files through the Storage API
  -- after the validation preflight; this delete is a safety net and must not block deletion.
  begin
    -- Supabase Storage blocks direct deletes unless this transaction-local flag is set.
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects
    where bucket_id = 'avatars'
      and split_part(name, '/', 1) = v_uid::text;
    get diagnostics v_avatar_count = row_count;
    perform set_config('storage.allow_delete_query', 'false', true);
  exception when insufficient_privilege then
    v_avatar_count := 0;
  end;

  -- Delete audit entries tied to this user: their own admin actions, profile-target
  -- entries, entries containing their UUID, current name/email, or a previous display
  -- name they used in self-service actions. A generic deletion entry is added below.
  delete from public.audit_logs a
  where a.actor_user_id = v_uid
     or a.entity_id = v_uid
     or a.details::text ilike '%' || v_uid::text || '%'
     or (v_full_name <> '' and (a.summary ilike '%' || v_full_name || '%' or a.details::text ilike '%' || v_full_name || '%'))
     or (v_email <> '' and (lower(a.summary) like '%' || v_email || '%' or lower(a.details::text) like '%' || v_email || '%'));
  get diagnostics v_audit_count = row_count;

  -- Invalidate the player's login code so a deleted account cannot be recreated with it.
  delete from public.login_codes where player_id = v_profile.player_id;
  get diagnostics v_login_code_count = row_count;

  -- Deleting the auth user cascades: profiles, league_members, fantasy_teams,
  -- fantasy_picks, fantasy_team_snapshots, fantasy_player_scores, notifications,
  -- push_tokens, and auth sessions/identities. Other references are set null.
  delete from auth.users where id = v_uid;
  if not found then
    raise exception 'Kimlik hesabı silinemedi. Lütfen tekrar deneyin.' using errcode = 'P0001';
  end if;

  insert into public.audit_logs (league_id, actor_user_id, action, entity_type, entity_id, summary, details)
  values (
    v_league_id,
    null,
    'account.deleted',
    'account',
    null,
    'Bir kullanıcı hesabını kalıcı olarak sildi.',
    jsonb_build_object(
      'deleted_role', v_role,
      'fantasy_teams', v_team_count,
      'snapshots', v_snapshot_count,
      'player_scores', v_score_count,
      'notifications', v_notification_count,
      'push_tokens', v_token_count,
      'scrubbed_calculations', v_calculation_count,
      'deleted_awards', v_award_count,
      'avatar_objects', v_avatar_count,
      'removed_audit_entries', v_audit_count,
      'deleted_login_codes', v_login_code_count
    )
  );

  return jsonb_build_object(
    'deleted', true,
    'fantasy_teams', v_team_count,
    'snapshots', v_snapshot_count,
    'player_scores', v_score_count,
    'notifications', v_notification_count,
    'push_tokens', v_token_count,
    'scrubbed_calculations', v_calculation_count,
    'deleted_awards', v_award_count,
    'avatar_objects', v_avatar_count,
    'removed_audit_entries', v_audit_count,
    'deleted_login_codes', v_login_code_count
  );
end;
$$;

comment on function public.delete_my_account(text, text) is
  'Kullanıcının kendi hesabını ve kişisel verilerini kalıcı olarak siler. Giriş kodu ve HESABIMI SIL onayı gerekir; işlem geri alınamaz ve giriş kodu geçersiz olur.';

notify pgrst, 'reload schema';
