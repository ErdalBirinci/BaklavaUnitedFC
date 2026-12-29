-- Persistent per-player login codes.
-- Admin users can see the codes in the users screen; code login is handled by the code-login Edge Function.

create table if not exists public.login_codes (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id) on delete cascade,
  player_id uuid not null unique references public.players(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9]{10}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists login_codes_set_updated_at on public.login_codes;
create trigger login_codes_set_updated_at
  before update on public.login_codes
  for each row execute function public.set_updated_at();

create or replace function public._generate_login_code()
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
    exit when not exists (select 1 from public.login_codes where code = v_code);
  end loop;
  return v_code;
end;
$$;

create or replace function public.create_login_code_for_player()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  insert into public.login_codes (league_id, player_id, code)
  values (new.league_id, new.id, public._generate_login_code())
  on conflict (player_id) do nothing;
  return new;
end;
$$;

-- Backfill one code for every existing player (including the admin's linked player).
do $$
declare
  v_player record;
begin
  for v_player in select p.id, p.league_id from public.players p loop
    if not exists (select 1 from public.login_codes lc where lc.player_id = v_player.id) then
      insert into public.login_codes (league_id, player_id, code)
      values (v_player.league_id, v_player.id, public._generate_login_code());
    end if;
  end loop;
end;
$$;

drop trigger if exists players_create_login_code on public.players;
create trigger players_create_login_code
  after insert on public.players
  for each row execute function public.create_login_code_for_player();

alter table public.login_codes enable row level security;

create policy login_codes_admin_select on public.login_codes for select to authenticated
  using (public.is_admin() and league_id = public.current_league_id());

revoke all on public.login_codes from anon, authenticated;
grant select on public.login_codes to authenticated;

create or replace function public.admin_generate_login_codes()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.profiles;
  v_player public.players;
  v_created integer := 0;
begin
  v_admin := public._require_admin();
  for v_player in
    select * from public.players where league_id = v_admin.league_id order by jersey_number nulls last, full_name
  loop
    if not exists (select 1 from public.login_codes where player_id = v_player.id) then
      insert into public.login_codes (league_id, player_id, code)
      values (v_admin.league_id, v_player.id, public._generate_login_code())
      on conflict (player_id) do nothing;
      v_created := v_created + 1;
    end if;
  end loop;

  if v_created > 0 then
    perform public._log_audit(
      v_admin.league_id, 'login_codes.generated', 'league', v_admin.league_id,
      v_created || ' oyuncu için giriş kodu oluşturuldu.',
      jsonb_build_object('created', v_created)
    );
  end if;

  return jsonb_build_object('created', v_created);
end;
$$;

revoke execute on function public.admin_generate_login_codes() from public, anon;
grant execute on function public.admin_generate_login_codes() to authenticated;
