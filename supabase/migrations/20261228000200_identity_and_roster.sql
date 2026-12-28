-- Baklava United FC — identity, invitations, profiles, fantasy team saving and roster lock

-- ---------------------------------------------------------------------------
-- Session helpers
-- ---------------------------------------------------------------------------

create or replace function public.current_user_id()
returns uuid
language sql
stable
set search_path = public
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), '')::uuid,
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  );
$$;

create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = public.current_user_id() and status = 'active';
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() = 'admin', false);
$$;

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('admin', 'manager'), false);
$$;

create or replace function public.current_league_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select league_id from public.profiles where id = public.current_user_id() and status = 'active';
$$;

create or replace function public._require_member()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
begin
  select * into v_profile
  from public.profiles
  where id = public.current_user_id()
    and status = 'active'
    and role in ('manager', 'admin');
  if not found then
    raise exception 'Bu işlem için aktif bir lig üyeliği gerekli.' using errcode = '42501';
  end if;
  return v_profile;
end;
$$;

create or replace function public._require_admin()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
begin
  select * into v_profile
  from public.profiles
  where id = public.current_user_id()
    and status = 'active'
    and role = 'admin';
  if not found then
    raise exception 'Bu işlem için yönetici yetkisi gerekli.' using errcode = '42501';
  end if;
  return v_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shared helpers: audit, notifications, Helsinki deadline
-- ---------------------------------------------------------------------------

create or replace function public._log_audit(
  p_league_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_summary text,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (league_id, actor_user_id, action, entity_type, entity_id, summary, details)
  values (p_league_id, public.current_user_id(), p_action, p_entity_type, p_entity_id, p_summary, coalesce(p_details, '{}'::jsonb));
end;
$$;

create or replace function public._notify_user(
  p_user_id uuid,
  p_league_id uuid,
  p_match_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_data jsonb default '{}'::jsonb,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce((select notifications_enabled from public.league_settings where league_id = p_league_id), false) then
    return;
  end if;
  insert into public.notifications (league_id, user_id, match_id, type, title, body, data, dedupe_key)
  values (p_league_id, p_user_id, p_match_id, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb), p_dedupe_key)
  on conflict (dedupe_key) do nothing;
end;
$$;

create or replace function public._notify_league(
  p_league_id uuid,
  p_match_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_data jsonb default '{}'::jsonb,
  p_dedupe_prefix text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce((select notifications_enabled from public.league_settings where league_id = p_league_id), false) then
    return;
  end if;
  insert into public.notifications (league_id, user_id, match_id, type, title, body, data, dedupe_key)
  select
    p_league_id,
    lm.user_id,
    p_match_id,
    p_type,
    p_title,
    p_body,
    coalesce(p_data, '{}'::jsonb),
    case when p_dedupe_prefix is null then null else p_dedupe_prefix || ':' || lm.user_id::text end
  from public.league_members lm
  join public.profiles pr on pr.id = lm.user_id and pr.status = 'active'
  where lm.league_id = p_league_id
    and lm.is_active
  on conflict (dedupe_key) do nothing;
end;
$$;

create or replace function public._helsinki_deadline(p_match_date timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
declare
  v_local timestamp;
  v_deadline_local timestamp;
begin
  v_local := p_match_date at time zone 'Europe/Helsinki';
  if extract(isodow from v_local) <> 5 then
    raise exception 'Maç günü Cuma olmalıdır.' using errcode = '22023';
  end if;
  -- Friday match -> Thursday 15:00 in Helsinki local time. Postgres resolves the
  -- correct UTC offset for the date, including Finnish daylight saving time.
  v_deadline_local := (v_local::date - 1) + time '15:00';
  return v_deadline_local at time zone 'Europe/Helsinki';
end;
$$;

create or replace function public._format_helsinki(p_timestamptz timestamptz)
returns text
language sql
stable
set search_path = public
as $$
  select to_char(p_timestamptz at time zone 'Europe/Helsinki', 'DD.MM.YYYY HH24:MI');
$$;

create or replace function public.get_server_time()
returns timestamptz
language sql
stable
set search_path = public
as $$
  select now();
$$;

-- ---------------------------------------------------------------------------
-- Invitation-only registration
-- ---------------------------------------------------------------------------

create or replace function public.redeem_invitation(p_code text, p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.current_user_id();
  v_profile public.profiles;
  v_inv public.invitations;
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_max_members integer;
begin
  if v_uid is null then
    raise exception 'Oturum bulunamadı. Lütfen tekrar giriş yapın.' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'Hesap profili bulunamadı.' using errcode = 'P0002';
  end if;
  if v_profile.role <> 'invited' then
    raise exception 'Bu hesap zaten bir lige kayıtlı.';
  end if;
  if v_profile.status <> 'active' then
    raise exception 'Bu hesap devre dışı bırakılmış.';
  end if;
  if v_code = '' then
    raise exception 'Davet kodu gerekli.';
  end if;
  if char_length(v_full_name) < 2 or char_length(v_full_name) > 60 then
    raise exception 'Ad soyad 2 ile 60 karakter arasında olmalıdır.';
  end if;

  select * into v_inv from public.invitations where code = v_code for update;
  if not found then
    raise exception 'Davet kodu geçersiz.';
  end if;
  if v_inv.status = 'revoked' then
    raise exception 'Bu davet kodu iptal edilmiş.';
  end if;
  if v_inv.status = 'accepted' then
    raise exception 'Bu davet kodu daha önce kullanılmış.';
  end if;
  if v_inv.expires_at <= now() then
    update public.invitations set status = 'expired' where id = v_inv.id and status = 'pending';
    raise exception 'Davet kodunun süresi dolmuş.';
  end if;
  if lower(v_inv.email) <> lower(v_profile.email) then
    raise exception 'Bu davet kodu farklı bir e-posta adresine ait.';
  end if;
  if exists (select 1 from public.profiles where player_id = v_inv.player_id) then
    raise exception 'Bu futbolcu profili başka bir hesapla eşleşmiş.';
  end if;

  select max_members into v_max_members from public.league_settings where league_id = v_inv.league_id;
  if coalesce(v_max_members, 25) <= (
    select count(*) from public.league_members where league_id = v_inv.league_id and is_active
  ) then
    raise exception 'Lig üye kontenjanı dolu.';
  end if;

  insert into public.league_members (league_id, user_id, role, is_active)
  values (v_inv.league_id, v_uid, v_inv.role, true);

  update public.profiles
  set league_id = v_inv.league_id,
      player_id = v_inv.player_id,
      full_name = v_full_name,
      role = v_inv.role,
      updated_at = now()
  where id = v_uid;

  update public.invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = v_uid
  where id = v_inv.id;

  perform public._log_audit(
    v_inv.league_id,
    'invitation.redeemed',
    'invitation',
    v_inv.id,
    v_full_name || ' davet kodunu kullanarak lige katıldı.',
    jsonb_build_object('user_id', v_uid, 'role', v_inv.role, 'player_id', v_inv.player_id, 'email', v_profile.email)
  );

  return jsonb_build_object(
    'role', v_inv.role,
    'league_id', v_inv.league_id,
    'player_id', v_inv.player_id,
    'full_name', v_full_name
  );
end;
$$;

create or replace function public.update_my_profile(p_full_name text, p_avatar_url text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_name text := trim(coalesce(p_full_name, ''));
  v_avatar text := nullif(trim(coalesce(p_avatar_url, '')), '');
begin
  v_profile := public._require_member();
  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Görünen ad 2 ile 60 karakter arasında olmalıdır.';
  end if;
  if v_avatar is not null and (char_length(v_avatar) > 500 or v_avatar !~* '^https?://') then
    raise exception 'Profil fotoğrafı bağlantısı geçersiz.';
  end if;

  update public.profiles
  set full_name = v_name,
      avatar_url = case when p_avatar_url is null then avatar_url else v_avatar end,
      updated_at = now()
  where id = v_profile.id;

  return jsonb_build_object('id', v_profile.id, 'full_name', v_name, 'avatar_url', coalesce(v_avatar, v_profile.avatar_url));
end;
$$;

create or replace function public.deactivate_my_account(p_password text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_profile public.profiles;
  v_hash text;
begin
  select * into v_profile from public.profiles where id = public.current_user_id() and status = 'active' for update;
  if not found then
    raise exception 'Aktif bir hesap bulunamadı.';
  end if;
  if v_profile.role = 'admin' and (
    select count(*) from public.profiles where role = 'admin' and status = 'active' and league_id = v_profile.league_id
  ) <= 1 then
    raise exception 'Tek yönetici hesabı devre dışı bırakılamaz.';
  end if;

  select encrypted_password into v_hash from auth.users where id = v_profile.id;
  if v_hash is null or extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    raise exception 'Şifreniz doğrulanamadı.';
  end if;

  update public.profiles
  set status = 'deactivated', deactivated_at = now(), updated_at = now()
  where id = v_profile.id;
  update public.league_members set is_active = false where user_id = v_profile.id;
  update public.push_tokens set is_active = false where user_id = v_profile.id;

  perform public._log_audit(
    v_profile.league_id,
    'account.deactivated',
    'profile',
    v_profile.id,
    v_profile.full_name || ' hesabını devre dışı bıraktı.',
    jsonb_build_object('email', v_profile.email)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Push tokens
-- ---------------------------------------------------------------------------

create or replace function public.register_push_token(
  p_expo_push_token text,
  p_platform text,
  p_device_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.current_user_id();
  v_token text := trim(coalesce(p_expo_push_token, ''));
begin
  perform public._require_member();
  if v_token = '' or char_length(v_token) > 300 then
    raise exception 'Push bildirim anahtarı geçersiz.';
  end if;
  if p_platform not in ('android', 'ios') then
    raise exception 'Desteklenmeyen cihaz platformu.';
  end if;

  insert into public.push_tokens (user_id, expo_push_token, platform, device_name, is_active)
  values (v_uid, v_token, p_platform, left(coalesce(p_device_name, ''), 120), true)
  on conflict (expo_push_token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        device_name = excluded.device_name,
        is_active = true,
        updated_at = now();
end;
$$;

create or replace function public.deactivate_push_token(p_expo_push_token text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.push_tokens
  set is_active = false, updated_at = now()
  where expo_push_token = p_expo_push_token and user_id = public.current_user_id();
$$;

-- ---------------------------------------------------------------------------
-- Fantasy team builder: save draft, submit, modify before the deadline
-- ---------------------------------------------------------------------------

create or replace function public.save_fantasy_team(
  p_match_id uuid,
  p_player_ids uuid[],
  p_captain_id uuid default null,
  p_submit boolean default false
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
  if v_count > 7 then
    raise exception 'Kadroya en fazla 7 futbolcu seçilebilir.';
  end if;
  if (select count(distinct x) from unnest(v_ids) as x) <> v_count then
    raise exception 'Aynı futbolcu kadroda birden fazla kez seçilemez.';
  end if;
  if v_count > 0 and exists (
    select 1 from unnest(v_ids) as x
    where not exists (
      select 1 from public.players p
      where p.id = x and p.league_id = v_profile.league_id and p.is_active
    )
  ) then
    raise exception 'Seçilen futbolculardan biri bu ligde aktif değil.';
  end if;

  if p_submit then
    if v_count <> 7 then
      raise exception 'Kadroyu tamamlamak için tam 7 futbolcu seçmelisiniz.';
    end if;
    if p_captain_id is null then
      raise exception 'Kadroyu tamamlamak için bir kaptan seçmelisiniz.';
    end if;
  end if;
  if p_captain_id is not null and not (p_captain_id = any(v_ids)) then
    raise exception 'Kaptan kadrodaki futbolculardan biri olmalıdır.';
  end if;

  select * into v_team from public.fantasy_teams where match_id = p_match_id and user_id = v_profile.id for update;
  if found and v_team.status in ('locked', 'incomplete') then
    raise exception 'Kadro kilitlendiği için değiştirilemez.';
  end if;

  v_status := case when p_submit then 'submitted' else 'draft' end;

  if not found then
    insert into public.fantasy_teams (league_id, season_id, match_id, user_id, status, submitted_at)
    values (v_profile.league_id, v_match.season_id, p_match_id, v_profile.id, v_status, case when p_submit then now() else null end)
    returning * into v_team;
  else
    update public.fantasy_teams
    set status = v_status,
        submitted_at = case when p_submit then now() else null end,
        updated_at = now()
    where id = v_team.id
    returning * into v_team;
  end if;

  delete from public.fantasy_picks where fantasy_team_id = v_team.id;
  if v_count > 0 then
    insert into public.fantasy_picks (fantasy_team_id, player_id, is_captain, pick_order)
    select v_team.id, x.player_id, (x.player_id = p_captain_id), (x.ord - 1)::int
    from unnest(v_ids) with ordinality as x(player_id, ord);
  end if;

  if p_submit then
    perform public._log_audit(
      v_profile.league_id,
      'fantasy_team.submitted',
      'fantasy_team',
      v_team.id,
      v_profile.full_name || ' ' || v_match.week_number || '. hafta kadrosunu tamamladı.',
      jsonb_build_object('match_id', p_match_id, 'player_ids', v_ids, 'captain_id', p_captain_id)
    );
  end if;

  return jsonb_build_object(
    'team_id', v_team.id,
    'status', v_team.status,
    'submitted_at', v_team.submitted_at,
    'pick_count', v_count,
    'captain_id', p_captain_id
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Deadline processing: lock teams, create immutable snapshots, reveal together
-- Callable by any signed-in user and by pg_cron. Only touches matches that are due.
-- ---------------------------------------------------------------------------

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
      and now() < roster_deadline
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
