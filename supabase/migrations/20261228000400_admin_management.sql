-- Baklava United FC — administration: invitations, members, players, seasons, settings, notifications

-- ---------------------------------------------------------------------------
-- Invitations and member management
-- ---------------------------------------------------------------------------

create or replace function public._generate_invitation_code()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text;
begin
  loop
    v_code := upper(substr(encode(extensions.gen_random_bytes(5), 'hex'), 1, 10));
    exit when not exists (select 1 from public.invitations where code = v_code);
  end loop;
  return v_code;
end;
$$;

create or replace function public.admin_create_invitation(
  p_player_id uuid,
  p_email text,
  p_role text default 'manager',
  p_expires_in_days integer default 14
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := coalesce(nullif(trim(p_role), ''), 'manager');
  v_player public.players;
  v_inv public.invitations;
  v_days integer := coalesce(p_expires_in_days, 14);
begin
  v_admin := public._require_admin();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'Geçerli bir e-posta adresi girin.';
  end if;
  if v_role not in ('manager', 'admin') then
    raise exception 'Davet rolü oyuncu veya yönetici olmalıdır.';
  end if;
  if v_days < 1 or v_days > 60 then
    raise exception 'Davet süresi 1 ile 60 gün arasında olmalıdır.';
  end if;

  select * into v_player from public.players where id = p_player_id and league_id = v_admin.league_id;
  if not found then
    raise exception 'Futbolcu bulunamadı.';
  end if;
  if not v_player.is_active then
    raise exception 'Pasif bir futbolcu için davet oluşturulamaz.';
  end if;
  if exists (select 1 from public.profiles where player_id = p_player_id) then
    raise exception 'Bu futbolcu zaten bir hesapla eşleşmiş.';
  end if;
  if exists (select 1 from public.invitations where player_id = p_player_id and status = 'pending' and expires_at > now()) then
    raise exception 'Bu futbolcu için zaten bekleyen bir davet var.';
  end if;
  if exists (select 1 from public.invitations where league_id = v_admin.league_id and lower(email) = v_email and status = 'pending' and expires_at > now()) then
    raise exception 'Bu e-posta için zaten bekleyen bir davet var.';
  end if;

  insert into public.invitations (league_id, email, code, role, player_id, expires_at, created_by)
  values (v_admin.league_id, v_email, public._generate_invitation_code(), v_role, p_player_id, now() + make_interval(days => v_days), v_admin.id)
  returning * into v_inv;

  perform public._log_audit(
    v_admin.league_id, 'invitation.created', 'invitation', v_inv.id,
    v_player.full_name || ' için ' || v_email || ' adresine davet oluşturuldu.',
    jsonb_build_object('email', v_email, 'role', v_role, 'player_id', p_player_id, 'expires_at', v_inv.expires_at)
  );

  return jsonb_build_object(
    'id', v_inv.id, 'email', v_inv.email, 'code', v_inv.code, 'role', v_inv.role,
    'player_id', v_inv.player_id, 'player_name', v_player.full_name, 'expires_at', v_inv.expires_at,
    'status', v_inv.status
  );
end;
$$;

create or replace function public.admin_revoke_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_inv public.invitations;
begin
  v_admin := public._require_admin();
  select * into v_inv from public.invitations where id = p_invitation_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Davet bulunamadı.';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Sadece bekleyen davetler iptal edilebilir.';
  end if;
  update public.invitations set status = 'revoked', revoked_at = now() where id = p_invitation_id;
  perform public._log_audit(
    v_admin.league_id, 'invitation.revoked', 'invitation', p_invitation_id,
    v_inv.email || ' adresine gönderilen davet iptal edildi.',
    jsonb_build_object('email', v_inv.email, 'player_id', v_inv.player_id)
  );
  return jsonb_build_object('id', p_invitation_id, 'status', 'revoked');
end;
$$;

create or replace function public.admin_set_member_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_target public.profiles;
  v_role text := trim(coalesce(p_role, ''));
begin
  v_admin := public._require_admin();
  if v_role not in ('manager', 'admin') then
    raise exception 'Geçersiz kullanıcı rolü.';
  end if;
  select * into v_target from public.profiles where id = p_user_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Kullanıcı bulunamadı.';
  end if;
  if v_target.role not in ('manager', 'admin') then
    raise exception 'Davetli kullanıcının rolü doğrudan değiştirilemez.';
  end if;
  if v_target.role = 'admin' and v_role = 'manager' and (
    select count(*) from public.profiles where league_id = v_admin.league_id and role = 'admin' and status = 'active'
  ) <= 1 then
    raise exception 'Son yöneticinin rolü düşürülemez.';
  end if;
  if v_target.id = v_admin.id and v_role = 'manager' then
    raise exception 'Kendi yönetici rolünüzü düşüremezsiniz.';
  end if;

  update public.profiles set role = v_role, updated_at = now() where id = p_user_id;
  update public.league_members set role = v_role, updated_at = now() where user_id = p_user_id and league_id = v_admin.league_id;

  perform public._log_audit(
    v_admin.league_id, 'member.role_changed', 'profile', p_user_id,
    v_target.full_name || ' kullanıcısının rolü "' || v_target.role || '" -> "' || v_role || '" olarak değiştirildi.',
    jsonb_build_object('old_role', v_target.role, 'new_role', v_role)
  );
  return jsonb_build_object('user_id', p_user_id, 'role', v_role);
end;
$$;

create or replace function public.admin_set_member_active(p_user_id uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_target public.profiles;
  v_active boolean := coalesce(p_active, false);
begin
  v_admin := public._require_admin();
  if p_active is null then
    raise exception 'Aktiflik durumu gerekli.';
  end if;
  select * into v_target from public.profiles where id = p_user_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Kullanıcı bulunamadı.';
  end if;
  if v_target.role not in ('manager', 'admin') then
    raise exception 'Davetli kullanıcılar bu ekrandan yönetilemez.';
  end if;
  if not v_active and v_target.id = v_admin.id then
    raise exception 'Kendi hesabınızı bu ekrandan devre dışı bırakamazsınız.';
  end if;
  if not v_active and v_target.role = 'admin' and (
    select count(*) from public.profiles where league_id = v_admin.league_id and role = 'admin' and status = 'active'
  ) <= 1 then
    raise exception 'Son yönetici hesabı devre dışı bırakılamaz.';
  end if;

  update public.profiles
  set status = case when v_active then 'active' else 'deactivated' end,
      deactivated_at = case when v_active then null else now() end,
      updated_at = now()
  where id = p_user_id;
  update public.league_members set is_active = v_active, updated_at = now() where user_id = p_user_id and league_id = v_admin.league_id;
  if not v_active then
    update public.push_tokens set is_active = false, updated_at = now() where user_id = p_user_id;
  end if;

  perform public._log_audit(
    v_admin.league_id, case when v_active then 'member.activated' else 'member.deactivated' end, 'profile', p_user_id,
    v_target.full_name || ' kullanıcısı ' || case when v_active then 'yeniden etkinleştirildi.' else 'devre dışı bırakıldı.' end,
    jsonb_build_object('email', v_target.email, 'active', v_active)
  );
  return jsonb_build_object('user_id', p_user_id, 'active', v_active);
end;
$$;

-- ---------------------------------------------------------------------------
-- Player pool management
-- ---------------------------------------------------------------------------

create or replace function public.admin_upsert_player(
  p_player_id uuid,
  p_full_name text,
  p_short_name text default null,
  p_jersey_number integer default null,
  p_position text default 'MID',
  p_photo_url text default null,
  p_bio text default null,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_player public.players;
  v_name text := trim(coalesce(p_full_name, ''));
  v_short text := nullif(trim(coalesce(p_short_name, '')), '');
  v_position text := upper(trim(coalesce(p_position, 'MID')));
  v_photo text := nullif(trim(coalesce(p_photo_url, '')), '');
  v_bio text := nullif(trim(coalesce(p_bio, '')), '');
  v_active boolean := coalesce(p_is_active, true);
  v_active_count integer;
begin
  v_admin := public._require_admin();
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Oyuncu adı 2 ile 80 karakter arasında olmalıdır.';
  end if;
  if v_short is not null and char_length(v_short) > 40 then
    raise exception 'Kısa ad en fazla 40 karakter olabilir.';
  end if;
  if v_position not in ('GK', 'DEF', 'MID', 'FWD') then
    raise exception 'Mevki GK, DEF, MID veya FWD olmalıdır.';
  end if;
  if p_jersey_number is not null and (p_jersey_number < 1 or p_jersey_number > 99) then
    raise exception 'Forma numarası 1 ile 99 arasında olmalıdır.';
  end if;
  if v_photo is not null and (char_length(v_photo) > 500 or v_photo !~* '^https?://') then
    raise exception 'Fotoğraf bağlantısı geçersiz.';
  end if;
  if v_bio is not null and char_length(v_bio) > 600 then
    raise exception 'Oyuncu notu en fazla 600 karakter olabilir.';
  end if;

  if p_player_id is null then
    select count(*) into v_active_count from public.players where league_id = v_admin.league_id and is_active;
    if v_active_count >= 25 then
      raise exception 'Ligde en fazla 25 aktif futbolcu bulunabilir. Önce bir futbolcuyu pasife alın.';
    end if;
    if p_jersey_number is not null and exists (
      select 1 from public.players where league_id = v_admin.league_id and jersey_number = p_jersey_number
    ) then
      raise exception 'Bu forma numarası başka bir futbolcuda kullanılıyor.';
    end if;
    insert into public.players (league_id, full_name, short_name, jersey_number, position, photo_url, bio, is_active)
    values (v_admin.league_id, v_name, v_short, p_jersey_number, v_position, v_photo, v_bio, v_active)
    returning * into v_player;
    perform public._log_audit(
      v_admin.league_id, 'player.created', 'player', v_player.id, v_name || ' futbolcu havuzuna eklendi.',
      jsonb_build_object('jersey_number', p_jersey_number, 'position', v_position, 'is_active', v_active)
    );
  else
    select * into v_player from public.players where id = p_player_id and league_id = v_admin.league_id for update;
    if not found then
      raise exception 'Futbolcu bulunamadı.';
    end if;
    if v_active and not v_player.is_active then
      select count(*) into v_active_count from public.players where league_id = v_admin.league_id and is_active;
      if v_active_count >= 25 then
        raise exception 'Ligde en fazla 25 aktif futbolcu bulunabilir. Önce bir futbolcuyu pasife alın.';
      end if;
    end if;
    if p_jersey_number is not null and exists (
      select 1 from public.players where league_id = v_admin.league_id and jersey_number = p_jersey_number and id <> p_player_id
    ) then
      raise exception 'Bu forma numarası başka bir futbolcuda kullanılıyor.';
    end if;
    update public.players
    set full_name = v_name, short_name = v_short, jersey_number = p_jersey_number, position = v_position,
        photo_url = v_photo, bio = v_bio, is_active = v_active, updated_at = now()
    where id = p_player_id
    returning * into v_player;
    perform public._log_audit(
      v_admin.league_id, 'player.updated', 'player', v_player.id, v_name || ' futbolcu bilgileri güncellendi.',
      jsonb_build_object('jersey_number', p_jersey_number, 'position', v_position, 'is_active', v_active, 'old_name', v_player.full_name)
    );
  end if;

  return jsonb_build_object(
    'id', v_player.id, 'full_name', v_player.full_name, 'short_name', v_player.short_name,
    'jersey_number', v_player.jersey_number, 'position', v_player.position,
    'photo_url', v_player.photo_url, 'bio', v_player.bio, 'is_active', v_player.is_active
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Seasons and scoring rule bootstrap
-- ---------------------------------------------------------------------------

create or replace function public.admin_upsert_season(
  p_season_id uuid default null,
  p_name text default null,
  p_starts_on date default null,
  p_ends_on date default null,
  p_set_active boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_season public.seasons;
  v_name text := trim(coalesce(p_name, ''));
  v_has_other_active boolean;
begin
  v_admin := public._require_admin();
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Sezon adı 2 ile 80 karakter arasında olmalıdır.';
  end if;
  if p_starts_on is null or p_ends_on is null then
    raise exception 'Sezon başlangıç ve bitiş tarihleri gerekli.';
  end if;
  if p_ends_on < p_starts_on then
    raise exception 'Sezon bitiş tarihi başlangıçtan önce olamaz.';
  end if;
  if exists (
    select 1 from public.seasons where league_id = v_admin.league_id and lower(name) = lower(v_name) and id is distinct from p_season_id
  ) then
    raise exception 'Bu adda bir sezon zaten var.';
  end if;

  if p_season_id is null then
    select exists (select 1 from public.seasons where league_id = v_admin.league_id and is_active) into v_has_other_active;
    insert into public.seasons (league_id, name, starts_on, ends_on, is_active, created_by)
    values (v_admin.league_id, v_name, p_starts_on, p_ends_on, (p_set_active or not v_has_other_active), v_admin.id)
    returning * into v_season;
    perform public._log_audit(
      v_admin.league_id, 'season.created', 'season', v_season.id, v_name || ' sezonu oluşturuldu.',
      jsonb_build_object('starts_on', p_starts_on, 'ends_on', p_ends_on, 'is_active', v_season.is_active)
    );
  else
    select * into v_season from public.seasons where id = p_season_id and league_id = v_admin.league_id for update;
    if not found then
      raise exception 'Sezon bulunamadı.';
    end if;
    update public.seasons set name = v_name, starts_on = p_starts_on, ends_on = p_ends_on, updated_at = now()
    where id = p_season_id
    returning * into v_season;
    perform public._log_audit(
      v_admin.league_id, 'season.updated', 'season', v_season.id, v_name || ' sezon bilgileri güncellendi.',
      jsonb_build_object('starts_on', p_starts_on, 'ends_on', p_ends_on)
    );
  end if;

  if p_set_active then
    update public.seasons set is_active = false, updated_at = now() where league_id = v_admin.league_id and id <> v_season.id and is_active;
    update public.seasons set is_active = true, updated_at = now() where id = v_season.id;
    v_season.is_active := true;
    perform public._log_audit(
      v_admin.league_id, 'season.activated', 'season', v_season.id, v_name || ' sezonu aktif sezon olarak seçildi.', '{}'::jsonb
    );
  elsif not exists (select 1 from public.seasons where league_id = v_admin.league_id and is_active) then
    update public.seasons set is_active = true, updated_at = now() where id = v_season.id;
    v_season.is_active := true;
  end if;

  insert into public.scoring_rules (league_id, season_id)
  values (v_admin.league_id, v_season.id)
  on conflict (season_id) do nothing;

  return jsonb_build_object(
    'id', v_season.id, 'name', v_season.name, 'starts_on', v_season.starts_on,
    'ends_on', v_season.ends_on, 'is_active', v_season.is_active
  );
end;
$$;

create or replace function public.admin_set_active_season(p_season_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_season public.seasons;
begin
  v_admin := public._require_admin();
  select * into v_season from public.seasons where id = p_season_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Sezon bulunamadı.';
  end if;
  update public.seasons set is_active = false, updated_at = now() where league_id = v_admin.league_id and id <> p_season_id and is_active;
  update public.seasons set is_active = true, updated_at = now() where id = p_season_id;
  insert into public.scoring_rules (league_id, season_id) values (v_admin.league_id, p_season_id) on conflict (season_id) do nothing;
  perform public._log_audit(
    v_admin.league_id, 'season.activated', 'season', p_season_id, v_season.name || ' sezonu aktif sezon olarak seçildi.', '{}'::jsonb
  );
  return jsonb_build_object('id', p_season_id, 'is_active', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- League settings and notifications
-- ---------------------------------------------------------------------------

create or replace function public.admin_update_league_settings(
  p_name text,
  p_description text default null,
  p_notifications_enabled boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_name text := trim(coalesce(p_name, ''));
  v_description text := nullif(trim(coalesce(p_description, '')), '');
  v_old public.leagues;
begin
  v_admin := public._require_admin();
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Lig adı 2 ile 80 karakter arasında olmalıdır.';
  end if;
  if v_description is not null and char_length(v_description) > 500 then
    raise exception 'Lig açıklaması en fazla 500 karakter olabilir.';
  end if;
  select * into v_old from public.leagues where id = v_admin.league_id for update;
  update public.leagues set name = v_name, description = v_description, updated_at = now() where id = v_admin.league_id;
  insert into public.league_settings (league_id, notifications_enabled, updated_by, updated_at)
  values (v_admin.league_id, coalesce(p_notifications_enabled, true), v_admin.id, now())
  on conflict (league_id) do update
    set notifications_enabled = excluded.notifications_enabled, updated_by = v_admin.id, updated_at = now();
  perform public._log_audit(
    v_admin.league_id, 'settings.updated', 'league', v_admin.league_id, 'Lig ve bildirim ayarları güncellendi.',
    jsonb_build_object('old_name', v_old.name, 'new_name', v_name, 'notifications_enabled', coalesce(p_notifications_enabled, true))
  );
  return jsonb_build_object('name', v_name, 'description', v_description, 'notifications_enabled', coalesce(p_notifications_enabled, true));
end;
$$;

create or replace function public.admin_send_notification(
  p_title text,
  p_body text,
  p_user_id uuid default null,
  p_type text default 'admin'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_title text := trim(coalesce(p_title, ''));
  v_body text := trim(coalesce(p_body, ''));
  v_count integer := 0;
begin
  v_admin := public._require_admin();
  if char_length(v_title) < 1 or char_length(v_title) > 120 then
    raise exception 'Bildirim başlığı 1 ile 120 karakter arasında olmalıdır.';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 1000 then
    raise exception 'Bildirim metni 1 ile 1000 karakter arasında olmalıdır.';
  end if;
  if not exists (select 1 from public.league_settings where league_id = v_admin.league_id and notifications_enabled) then
    raise exception 'Bildirimler uygulama ayarlarından kapalı. Önce bildirimleri açın.';
  end if;

  if p_user_id is null then
    insert into public.notifications (league_id, user_id, type, title, body, data)
    select v_admin.league_id, lm.user_id, coalesce(nullif(trim(p_type), ''), 'admin'), v_title, v_body,
           jsonb_build_object('screen', 'notifications', 'sent_by', v_admin.id)
    from public.league_members lm
    join public.profiles pr on pr.id = lm.user_id and pr.status = 'active'
    where lm.league_id = v_admin.league_id and lm.is_active;
    get diagnostics v_count = row_count;
  else
    if not exists (
      select 1 from public.league_members lm join public.profiles pr on pr.id = lm.user_id and pr.status = 'active'
      where lm.league_id = v_admin.league_id and lm.user_id = p_user_id and lm.is_active
    ) then
      raise exception 'Alıcı kullanıcı bulunamadı.';
    end if;
    insert into public.notifications (league_id, user_id, type, title, body, data)
    values (v_admin.league_id, p_user_id, coalesce(nullif(trim(p_type), ''), 'admin'), v_title, v_body,
            jsonb_build_object('screen', 'notifications', 'sent_by', v_admin.id));
    v_count := 1;
  end if;

  perform public._log_audit(
    v_admin.league_id, 'notification.sent', 'notification', null,
    'Yönetici bildirimi gönderildi: ' || v_title,
    jsonb_build_object('title', v_title, 'body', v_body, 'recipient_user_id', p_user_id, 'recipient_count', v_count)
  );
  return jsonb_build_object('recipient_count', v_count);
end;
$$;

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.notifications
  set is_read = true, read_at = coalesce(read_at, now())
  where id = p_notification_id and user_id = public.current_user_id();
$$;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.notifications
  set is_read = true, read_at = coalesce(read_at, now())
  where user_id = public.current_user_id() and is_read = false;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Initial administrator bootstrap (service_role only, one-time)
-- ---------------------------------------------------------------------------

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

  update public.invitations set status = 'revoked', revoked_at = now()
  where player_id = v_player.id and status = 'pending';

  insert into public.audit_logs (league_id, actor_user_id, action, entity_type, entity_id, summary, details)
  values (p_league_id, null, 'league.bootstrapped', 'profile', p_user_id, 'İlk yönetici hesabı oluşturuldu.',
          jsonb_build_object('user_id', p_user_id, 'player_id', v_player.id, 'full_name', v_name));

  return jsonb_build_object('user_id', p_user_id, 'league_id', p_league_id, 'player_id', v_player.id, 'role', 'admin', 'full_name', v_name);
end;
$$;

-- ---------------------------------------------------------------------------
-- Home dashboard aggregate (returns only data the signed-in manager may see)
-- ---------------------------------------------------------------------------

create or replace function public.get_home_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_season public.seasons;
  v_match public.matches;
  v_weekly record;
  v_season_row record;
  v_has_weekly boolean := false;
  v_has_season_row boolean := false;
  v_team public.fantasy_teams;
  v_pick_count integer := 0;
  v_top_five jsonb := '[]'::jsonb;
  v_recent jsonb := '[]'::jsonb;
  v_highest_weekly jsonb := null;
  v_finalized_count integer := 0;
  v_team_a public.match_teams;
  v_team_b public.match_teams;
begin
  select * into v_profile from public.profiles where id = public.current_user_id() and status = 'active' and role in ('manager', 'admin');
  if not found then
    raise exception 'Bu işlem için aktif bir lig üyeliği gerekli.' using errcode = '42501';
  end if;

  select * into v_season from public.seasons where league_id = v_profile.league_id and is_active limit 1;

  if v_season.id is not null then
    select * into v_match from public.matches
    where season_id = v_season.id
    order by
      case when status in ('scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then 0 else 1 end,
      case when status in ('scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then match_date end asc,
      match_date desc
    limit 1;
  end if;

  if v_match.id is not null then
    select * into v_team_a from public.match_teams where match_id = v_match.id and side = 'A';
    select * into v_team_b from public.match_teams where match_id = v_match.id and side = 'B';

    select * into v_team from public.fantasy_teams where match_id = v_match.id and user_id = v_profile.id;
    if found then
      select count(*) into v_pick_count from public.fantasy_picks where fantasy_team_id = v_team.id;
    end if;

    if v_match.status = 'completed' then
      select * into v_weekly from public.v_weekly_leaderboard where match_id = v_match.id and user_id = v_profile.id;
      v_has_weekly := found;
      select to_jsonb(w) into v_highest_weekly from public.v_weekly_leaderboard w
      where w.match_id = v_match.id order by w.rank asc limit 1;
    end if;
  end if;

  if v_season.id is not null then
    select count(*) into v_finalized_count from public.matches where season_id = v_season.id and status = 'completed';

    select jsonb_agg(to_jsonb(t) order by t.rank asc, t.manager_name asc) into v_top_five
    from (
      select * from public.v_season_leaderboard
      where season_id = v_season.id and rank <= 5
      order by rank asc, manager_name asc
      limit 5
    ) as t;

    select * into v_season_row from public.v_season_leaderboard where season_id = v_season.id and user_id = v_profile.id;
    v_has_season_row := found;
    if v_finalized_count = 0 then
      v_top_five := '[]'::jsonb;
      v_has_season_row := false;
    end if;

    select coalesce(jsonb_agg(to_jsonb(r) order by r.match_date desc), '[]'::jsonb) into v_recent
    from (
      select
        m.id as match_id, m.week_number, m.match_date,
        ta.name as team_a_name, tb.name as team_b_name, ta.score as team_a_score, tb.score as team_b_score,
        coalesce((v_team_totals.value), 0) as my_points
      from (
        select m2.id, m2.week_number, m2.match_date
        from public.matches m2
        where m2.season_id = v_season.id and m2.status = 'completed'
        order by m2.match_date desc
        limit 3
      ) m
      join public.match_teams ta on ta.match_id = m.id and ta.side = 'A'
      join public.match_teams tb on tb.match_id = m.id and tb.side = 'B'
      left join public.fantasy_score_calculations c on c.match_id = m.id and c.status = 'published'
      left join lateral (
        select k.value from jsonb_each_text(c.team_totals) as k(key, value)
        where k.key = v_profile.id::text
      ) as v_team_totals on true
    ) r;
  end if;

  return jsonb_build_object(
    'server_time', now(),
    'league', (select jsonb_build_object('id', l.id, 'name', l.name, 'description', l.description) from public.leagues l where l.id = v_profile.league_id),
    'season', case when v_season.id is null then null else jsonb_build_object('id', v_season.id, 'name', v_season.name, 'starts_on', v_season.starts_on, 'ends_on', v_season.ends_on) end,
    'profile', jsonb_build_object('id', v_profile.id, 'full_name', v_profile.full_name, 'avatar_url', v_profile.avatar_url, 'role', v_profile.role, 'player_id', v_profile.player_id),
    'current_match', case when v_match.id is null then null else jsonb_build_object(
      'id', v_match.id, 'week_number', v_match.week_number, 'match_date', v_match.match_date,
      'roster_deadline', v_match.roster_deadline, 'status', v_match.status, 'notes', v_match.notes,
      'team_a', jsonb_build_object('name', v_team_a.name, 'score', v_team_a.score),
      'team_b', jsonb_build_object('name', v_team_b.name, 'score', v_team_b.score)
    ) end,
    'my_team', jsonb_build_object(
      'status', coalesce(v_team.status, 'none'), 'pick_count', v_pick_count,
      'submitted_at', v_team.submitted_at, 'locked_at', v_team.locked_at
    ),
    'my_weekly', case when not v_has_weekly then null else jsonb_build_object('points', v_weekly.fantasy_points, 'rank', v_weekly.rank) end,
    'my_season', case when not v_has_season_row then null else jsonb_build_object('points', v_season_row.total_points, 'rank', v_season_row.rank, 'matches_scored', v_season_row.matches_scored) end,
    'season_finalized_matches', v_finalized_count,
    'top_five', coalesce(v_top_five, '[]'::jsonb),
    'highest_weekly', v_highest_weekly,
    'recent_results', coalesce(v_recent, '[]'::jsonb)
  );
end;
$$;
