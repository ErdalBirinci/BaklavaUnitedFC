-- Raise the active player pool limit from 25 to 26.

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
    if v_active_count >= 26 then
      raise exception 'Ligde en fazla 26 aktif futbolcu bulunabilir. Önce bir futbolcuyu pasife alın.';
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
      if v_active_count >= 26 then
        raise exception 'Ligde en fazla 26 aktif futbolcu bulunabilir. Önce bir futbolcuyu pasife alın.';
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

