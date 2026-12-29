-- Baklava United FC — permanent in-app account deletion with the player's login code.
--
-- Code-only accounts do not know their internal random password, so account deletion
-- verifies the account's persistent 10-character login code (case-insensitive, spaces ignored)
-- plus the typed HESABIMI SIL confirmation instead of a password.
-- Deleting the account also removes its login code, so the same code cannot recreate it.

drop function if exists public.delete_my_account(text, text);
drop function if exists public.verify_account_deletion(text, text);
drop function if exists public._validate_account_deletion(text, text);

create or replace function public._validate_account_deletion(p_code text, p_confirmation text)
returns public.profiles
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := public.current_user_id();
  v_profile public.profiles;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g'));
  v_confirmation text := regexp_replace(upper(translate(trim(coalesce(p_confirmation, '')), 'iıİI', 'IIII')), '\s+', ' ', 'g');
  v_other_active_members integer := 0;
begin
  if v_uid is null then
    raise exception 'Oturum bulunamadı. Lütfen yeniden giriş yap.' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'Silinecek bir hesap bulunamadı.' using errcode = 'P0002';
  end if;

  if v_confirmation <> 'HESABIMI SIL' then
    raise exception 'Onay metni hatalı. Hesabını silmek için HESABIMI SIL yazmalısın.' using errcode = '22023';
  end if;

  if v_code = '' then
    raise exception 'Giriş kodu gerekli.' using errcode = '22023';
  end if;
  if v_profile.player_id is null then
    raise exception 'Hesabına bağlı bir giriş kodu bulunamadı. Lütfen lig yöneticisiyle iletişime geç.' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.login_codes lc
    where lc.player_id = v_profile.player_id
      and lc.code = v_code
  ) then
    raise exception 'Giriş kodu doğrulanamadı.' using errcode = '28P01';
  end if;

  -- Keep the league manageable: the only admin can delete their account when they
  -- are the only active member. If other members exist, another admin must be set first.
  if v_profile.role = 'admin' and v_profile.league_id is not null then
    select count(*) into v_other_active_members
    from public.league_members lm
    join public.profiles pr on pr.id = lm.user_id and pr.status = 'active'
    where lm.league_id = v_profile.league_id
      and lm.is_active
      and lm.user_id <> v_uid;

    if v_other_active_members > 0 and not exists (
      select 1 from public.profiles
      where league_id = v_profile.league_id
        and role = 'admin'
        and status = 'active'
        and id <> v_uid
    ) then
      raise exception 'Ligde başka aktif üye var. Hesabını silmeden önce en az bir üyeyi yönetici yapmalısın.' using errcode = 'P0001';
    end if;
  end if;

  return v_profile;
end;
$$;

-- Validation-only preflight. Returns no personal data and changes nothing.
create or replace function public.verify_account_deletion(p_code text, p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._validate_account_deletion(p_code, p_confirmation);
  return jsonb_build_object('ok', true);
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
  v_invitation_count integer := 0;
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

  -- Delete invitations that contain the user's email or were accepted by the user.
  delete from public.invitations
  where accepted_by = v_uid
     or (v_email <> '' and lower(email) = v_email);
  get diagnostics v_invitation_count = row_count;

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
      'invitations', v_invitation_count,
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
    'invitations', v_invitation_count,
    'scrubbed_calculations', v_calculation_count,
    'deleted_awards', v_award_count,
    'avatar_objects', v_avatar_count,
    'removed_audit_entries', v_audit_count,
    'deleted_login_codes', v_login_code_count
  );
end;
$$;

comment on function public._validate_account_deletion(text, text) is
  'Hesap silme ön doğrulaması: giriş kodu, onay metni ve son yönetici kuralını kontrol eder.';
comment on function public.verify_account_deletion(text, text) is
  'Hesap silme ön kontrolü. Veri değiştirmez; avatar temizliğinden önce giriş kodunu ve onayı doğrular.';
comment on function public.delete_my_account(text, text) is
  'Kullanıcının kendi hesabını ve kişisel verilerini kalıcı olarak siler. Giriş kodu ve HESABIMI SIL onayı gerekir; işlem geri alınamaz ve giriş kodu geçersiz olur.';

revoke all on function public._validate_account_deletion(text, text) from public, anon, authenticated;
revoke all on function public.verify_account_deletion(text, text) from public, anon, authenticated;
revoke all on function public.delete_my_account(text, text) from public, anon, authenticated;

grant execute on function public._validate_account_deletion(text, text) to service_role;
grant execute on function public.verify_account_deletion(text, text) to authenticated, service_role;
grant execute on function public.delete_my_account(text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
