-- Baklava United FC — match management, official statistics, scoring engine and recalculation

-- ---------------------------------------------------------------------------
-- Match administration
-- ---------------------------------------------------------------------------

create or replace function public.admin_create_match(
  p_season_id uuid,
  p_week_number integer,
  p_match_date timestamptz,
  p_team_a_name text,
  p_team_b_name text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_season public.seasons;
  v_deadline timestamptz;
  v_match public.matches;
  v_team_a text := trim(coalesce(p_team_a_name, ''));
  v_team_b text := trim(coalesce(p_team_b_name, ''));
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  v_admin := public._require_admin();
  select * into v_season from public.seasons where id = p_season_id and league_id = v_admin.league_id;
  if not found then
    raise exception 'Sezon bulunamadı.';
  end if;
  if p_week_number is null or p_week_number < 1 or p_week_number > 99 then
    raise exception 'Hafta numarası 1 ile 99 arasında olmalıdır.';
  end if;
  if p_match_date is null then
    raise exception 'Maç tarihi gerekli.';
  end if;
  if v_team_a = '' or v_team_b = '' then
    raise exception 'İki takım adı da girilmelidir.';
  end if;
  if char_length(v_team_a) > 60 or char_length(v_team_b) > 60 then
    raise exception 'Takım adları en fazla 60 karakter olabilir.';
  end if;
  if lower(v_team_a) = lower(v_team_b) then
    raise exception 'Takım adları birbirinden farklı olmalıdır.';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception 'Maç notu en fazla 1000 karakter olabilir.';
  end if;
  if exists (select 1 from public.matches where season_id = p_season_id and week_number = p_week_number) then
    raise exception 'Bu sezonda % numaralı hafta zaten var.', p_week_number;
  end if;

  v_deadline := public._helsinki_deadline(p_match_date);
  if p_match_date <= now() then
    raise exception 'Maç tarihi gelecekte olmalıdır.';
  end if;
  if v_deadline <= now() then
    raise exception 'Kadro kilidi saati geçmiş bir maç oluşturulamaz. Lütfen ileri bir Cuma tarihi seçin.';
  end if;

  insert into public.matches (league_id, season_id, week_number, match_date, roster_deadline, status, notes, created_by)
  values (v_admin.league_id, p_season_id, p_week_number, p_match_date, v_deadline, 'scheduled', v_notes, v_admin.id)
  returning * into v_match;

  insert into public.match_teams (match_id, side, name) values
    (v_match.id, 'A', v_team_a),
    (v_match.id, 'B', v_team_b);

  perform public._log_audit(
    v_admin.league_id,
    'match.created',
    'match',
    v_match.id,
    p_week_number || '. hafta maçı oluşturuldu: ' || v_team_a || ' - ' || v_team_b,
    jsonb_build_object('match_date', p_match_date, 'roster_deadline', v_deadline, 'week_number', p_week_number)
  );

  perform public._notify_league(
    v_admin.league_id,
    v_match.id,
    'new_match',
    'Yeni Hafta Maçı',
    'Yeni haftanın maçı oluşturuldu. Kadronu oluşturmaya başlayabilirsin.',
    jsonb_build_object('match_id', v_match.id, 'screen', 'team'),
    'match_created:' || v_match.id::text
  );

  return jsonb_build_object(
    'id', v_match.id, 'week_number', v_match.week_number, 'match_date', v_match.match_date,
    'roster_deadline', v_match.roster_deadline, 'status', v_match.status
  );
end;
$$;

create or replace function public.admin_update_match(
  p_match_id uuid,
  p_week_number integer,
  p_match_date timestamptz,
  p_team_a_name text,
  p_team_b_name text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_deadline timestamptz;
  v_team_a text := trim(coalesce(p_team_a_name, ''));
  v_team_b text := trim(coalesce(p_team_b_name, ''));
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  v_admin := public._require_admin();
  select * into v_match from public.matches where id = p_match_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status <> 'scheduled' or now() >= v_match.roster_deadline then
    raise exception 'Sadece kadro penceresi açık maçlar düzenlenebilir.';
  end if;
  if p_week_number is null or p_week_number < 1 or p_week_number > 99 then
    raise exception 'Hafta numarası 1 ile 99 arasında olmalıdır.';
  end if;
  if exists (select 1 from public.matches where season_id = v_match.season_id and week_number = p_week_number and id <> p_match_id) then
    raise exception 'Bu sezonda % numaralı hafta zaten var.', p_week_number;
  end if;
  if v_team_a = '' or v_team_b = '' then
    raise exception 'İki takım adı da girilmelidir.';
  end if;
  if char_length(v_team_a) > 60 or char_length(v_team_b) > 60 then
    raise exception 'Takım adları en fazla 60 karakter olabilir.';
  end if;
  if lower(v_team_a) = lower(v_team_b) then
    raise exception 'Takım adları birbirinden farklı olmalıdır.';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception 'Maç notu en fazla 1000 karakter olabilir.';
  end if;

  v_deadline := public._helsinki_deadline(p_match_date);
  if p_match_date <= now() or v_deadline <= now() then
    raise exception 'Yeni maç tarihi ve kadro kilit saati gelecekte olmalıdır.';
  end if;

  update public.matches
  set week_number = p_week_number, match_date = p_match_date, roster_deadline = v_deadline, notes = v_notes, updated_at = now()
  where id = p_match_id;

  update public.match_teams set name = v_team_a, updated_at = now() where match_id = p_match_id and side = 'A';
  update public.match_teams set name = v_team_b, updated_at = now() where match_id = p_match_id and side = 'B';

  perform public._log_audit(
    v_admin.league_id,
    'match.updated',
    'match',
    p_match_id,
    p_week_number || '. hafta maç bilgileri güncellendi.',
    jsonb_build_object('old', to_jsonb(v_match), 'match_date', p_match_date, 'roster_deadline', v_deadline, 'team_a', v_team_a, 'team_b', v_team_b)
  );

  return jsonb_build_object('id', p_match_id, 'week_number', p_week_number, 'match_date', p_match_date, 'roster_deadline', v_deadline);
end;
$$;

create or replace function public.admin_set_match_status(
  p_match_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_target text := lower(trim(coalesce(p_status, '')));
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_title text;
  v_body text;
begin
  v_admin := public._require_admin();
  perform public.process_roster_deadlines();

  select * into v_match from public.matches where id = p_match_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;

  if v_target = 'in_progress' and v_match.status = 'rosters_locked' then
    null;
  elsif v_target = 'stats_pending' and v_match.status in ('rosters_locked', 'in_progress') then
    null;
  elsif v_target = 'postponed' and v_match.status in ('scheduled', 'rosters_locked', 'in_progress', 'stats_pending') then
    null;
  elsif v_target = 'cancelled' and v_match.status in ('scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'postponed') then
    null;
  else
    raise exception 'Maç durumu "%" mevcut durumdan değiştirilemez.', v_target;
  end if;

  if v_target in ('postponed', 'cancelled') and (v_reason is null or char_length(v_reason) < 3) then
    raise exception 'Erteleme veya iptal için kısa bir açıklama girin.';
  end if;

  update public.matches set status = v_target, updated_at = now() where id = p_match_id;

  if v_target = 'in_progress' then
    v_title := 'Maç Başladı';
    v_body := v_match.week_number || '. hafta maçı başladı.';
  elsif v_target = 'postponed' then
    v_title := 'Maç Ertelendi';
    v_body := v_match.week_number || '. hafta maçı ertelendi. Açıklama: ' || v_reason;
  elsif v_target = 'cancelled' then
    v_title := 'Maç İptal Edildi';
    v_body := v_match.week_number || '. hafta maçı iptal edildi. Bu maç için puan verilmeyecek. Açıklama: ' || v_reason;
  end if;

  if v_title is not null then
    perform public._notify_league(
      v_admin.league_id, p_match_id, 'match_status', v_title, v_body,
      jsonb_build_object('match_id', p_match_id, 'status', v_target),
      'match_' || v_target || ':' || p_match_id::text
    );
  end if;

  perform public._log_audit(
    v_admin.league_id, 'match.status_changed', 'match', p_match_id,
    v_match.week_number || '. hafta maç durumu "' || v_match.status || '" -> "' || v_target || '" olarak değiştirildi.',
    jsonb_build_object('old_status', v_match.status, 'new_status', v_target, 'reason', v_reason)
  );

  return jsonb_build_object('id', p_match_id, 'status', v_target);
end;
$$;

-- ---------------------------------------------------------------------------
-- Official statistics entry. Draft save is allowed; submit sends to approval.
-- ---------------------------------------------------------------------------

create or replace function public.admin_save_match_stats(
  p_match_id uuid,
  p_team_a_score integer,
  p_team_b_score integer,
  p_stats jsonb,
  p_submit boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_item jsonb;
  v_clean jsonb := '[]'::jsonb;
  v_seen uuid[] := array[]::uuid[];
  v_player_id uuid;
  v_side text;
  v_played boolean;
  v_goals integer;
  v_assists integer;
  v_goals_a integer := 0;
  v_goals_b integer := 0;
  v_assists_a integer := 0;
  v_assists_b integer := 0;
  v_old_stats jsonb;
  v_old_scores jsonb;
  v_status text;
begin
  v_admin := public._require_admin();
  perform public.process_roster_deadlines();

  select * into v_match from public.matches where id = p_match_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status not in ('rosters_locked', 'in_progress', 'stats_pending', 'pending_approval') then
    raise exception 'Bu maç için istatistik girilemez. Önce kadro kilidi uygulanmalıdır.';
  end if;
  if p_team_a_score is null or p_team_b_score is null or p_team_a_score < 0 or p_team_b_score < 0 or p_team_a_score > 99 or p_team_b_score > 99 then
    raise exception 'Takım skorları 0 ile 99 arasında olmalıdır.';
  end if;
  if p_stats is null or jsonb_typeof(p_stats) <> 'array' then
    raise exception 'İstatistik verisi geçersiz.';
  end if;

  for v_item in select value from jsonb_array_elements(p_stats) loop
    if v_item->>'player_id' is null then
      raise exception 'İstatistik satırında oyuncu bilgisi eksik.';
    end if;
    v_player_id := (v_item->>'player_id')::uuid;
    if v_player_id = any(v_seen) then
      raise exception 'Aynı oyuncu için birden fazla istatistik satırı gönderilemez.';
    end if;
    v_seen := array_append(v_seen, v_player_id);

    if not exists (select 1 from public.players where id = v_player_id and league_id = v_admin.league_id) then
      raise exception 'İstatistik girilen oyuncu bu lige ait değil.';
    end if;

    v_side := upper(trim(coalesce(v_item->>'team_side', '')));
    if v_side not in ('A', 'B') then
      raise exception 'Oyuncu takım tarafı A veya B olmalıdır.';
    end if;
    if not (v_item ? 'played') or jsonb_typeof(v_item->'played') <> 'boolean' then
      raise exception 'Oyuncu katılım bilgisi eksik.';
    end if;
    v_played := (v_item->>'played')::boolean;
    v_goals := coalesce((v_item->>'goals')::integer, 0);
    v_assists := coalesce((v_item->>'assists')::integer, 0);
    if v_goals < 0 or v_assists < 0 then
      raise exception 'Gol ve asist sayıları negatif olamaz.';
    end if;
    if not v_played and (v_goals > 0 or v_assists > 0) then
      raise exception 'Oynamayan bir oyuncu için gol veya asist girilemez.';
    end if;

    if v_side = 'A' then
      v_goals_a := v_goals_a + v_goals;
      v_assists_a := v_assists_a + v_assists;
      if v_goals > p_team_a_score then
        raise exception 'Bir oyuncunun gol sayısı takımının toplam skorundan fazla olamaz.';
      end if;
    else
      v_goals_b := v_goals_b + v_goals;
      v_assists_b := v_assists_b + v_assists;
      if v_goals > p_team_b_score then
        raise exception 'Bir oyuncunun gol sayısı takımının toplam skorundan fazla olamaz.';
      end if;
    end if;

    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'player_id', v_player_id, 'team_side', v_side, 'played', v_played, 'goals', v_goals, 'assists', v_assists
    ));
  end loop;

  if v_goals_a <> p_team_a_score then
    raise exception 'Takım A için girilen gollerin toplamı (%) takım skoru (%) ile uyuşmuyor.', v_goals_a, p_team_a_score;
  end if;
  if v_goals_b <> p_team_b_score then
    raise exception 'Takım B için girilen gollerin toplamı (%) takım skoru (%) ile uyuşmuyor.', v_goals_b, p_team_b_score;
  end if;
  if v_assists_a > p_team_a_score then
    raise exception 'Takım A için asist toplamı gol sayısından fazla olamaz.';
  end if;
  if v_assists_b > p_team_b_score then
    raise exception 'Takım B için asist toplamı gol sayısından fazla olamaz.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(pms) order by pms.player_id), '[]'::jsonb) into v_old_stats
  from public.player_match_stats pms where pms.match_id = p_match_id;
  select jsonb_build_object(
    'A', (select score from public.match_teams where match_id = p_match_id and side = 'A'),
    'B', (select score from public.match_teams where match_id = p_match_id and side = 'B')
  ) into v_old_scores;

  update public.match_teams set score = p_team_a_score, updated_at = now() where match_id = p_match_id and side = 'A';
  update public.match_teams set score = p_team_b_score, updated_at = now() where match_id = p_match_id and side = 'B';

  delete from public.player_match_stats where match_id = p_match_id;
  delete from public.match_participants where match_id = p_match_id;

  insert into public.match_participants (match_id, player_id, team_side, played)
  select p_match_id, (e->>'player_id')::uuid, e->>'team_side', (e->>'played')::boolean
  from jsonb_array_elements(v_clean) as e;

  insert into public.player_match_stats (match_id, player_id, team_side, participated, goals, assists)
  select p_match_id, (e->>'player_id')::uuid, e->>'team_side', (e->>'played')::boolean,
         (e->>'goals')::integer, (e->>'assists')::integer
  from jsonb_array_elements(v_clean) as e;

  v_status := case when p_submit then 'pending_approval' else 'stats_pending' end;

  update public.matches
  set status = v_status,
      stats_submitted_at = case when p_submit then now() else null end,
      stats_submitted_by = case when p_submit then v_admin.id else null end,
      updated_at = now()
  where id = p_match_id;

  perform public._log_audit(
    v_admin.league_id,
    case when p_submit then 'match.stats_submitted' else 'match.stats_saved' end,
    'match',
    p_match_id,
    v_match.week_number || '. hafta istatistikleri ' || case when p_submit then 'onaya gönderildi.' else 'taslak olarak kaydedildi.' end,
    jsonb_build_object(
      'old_scores', v_old_scores, 'new_scores', jsonb_build_object('A', p_team_a_score, 'B', p_team_b_score),
      'old_stats', v_old_stats, 'new_stats', v_clean, 'submitted', p_submit
    )
  );

  return jsonb_build_object('match_id', p_match_id, 'status', v_status, 'stats_count', jsonb_array_length(v_clean), 'submitted', p_submit);
end;
$$;

-- ---------------------------------------------------------------------------
-- Scoring engine
-- ---------------------------------------------------------------------------

create or replace function public._calculate_match_scores(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.current_user_id();
  v_match public.matches;
  v_rule public.scoring_rules;
  v_score_a integer;
  v_score_b integer;
  v_winning_side text;
  v_source_hash text;
  v_existing public.fantasy_score_calculations;
  v_calc public.fantasy_score_calculations;
  v_version integer;
  v_snapshot record;
  v_pick record;
  v_player public.players;
  v_pms public.player_match_stats;
  v_side text;
  v_participated boolean;
  v_goals integer;
  v_assists integer;
  v_winning_bonus numeric(8,2);
  v_goal_points numeric(8,2);
  v_assist_points numeric(8,2);
  v_base numeric(8,2);
  v_mult numeric(5,2);
  v_final numeric(8,2);
  v_team_total numeric(8,2);
  v_team_totals jsonb := '{}'::jsonb;
  v_teams_breakdown jsonb := '[]'::jsonb;
  v_player_breakdown jsonb;
  v_team_breakdown jsonb;
  v_winning_team_name text;
  v_max numeric;
  v_max_goals integer;
  v_completed_teams integer;
  v_p uuid;
  v_selected integer;
  v_max_selected integer := 0;
  v_selected_players uuid[] := array[]::uuid[];
  v_selected_counts integer[] := array[]::integer[];
  i integer;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  select * into v_rule from public.scoring_rules where season_id = v_match.season_id and is_active = true limit 1;
  if not found then
    raise exception 'Bu sezon için aktif bir puanlama kuralı bulunamadı.';
  end if;

  select score into v_score_a from public.match_teams where match_id = p_match_id and side = 'A';
  select score into v_score_b from public.match_teams where match_id = p_match_id and side = 'B';
  if v_score_a is null or v_score_b is null then
    raise exception 'Onaydan önce iki takımın da final skoru girilmelidir.';
  end if;

  if (select coalesce(sum(goals), 0) from public.player_match_stats where match_id = p_match_id and team_side = 'A') <> v_score_a then
    raise exception 'Takım A gol istatistikleri skorla uyuşmuyor. İstatistikleri kontrol edin.';
  end if;
  if (select coalesce(sum(goals), 0) from public.player_match_stats where match_id = p_match_id and team_side = 'B') <> v_score_b then
    raise exception 'Takım B gol istatistikleri skorla uyuşmuyor. İstatistikleri kontrol edin.';
  end if;
  if exists (
    select 1 from public.player_match_stats pms
    join public.match_participants mp on mp.match_id = pms.match_id and mp.player_id = pms.player_id
    where pms.match_id = p_match_id and (mp.team_side <> pms.team_side or mp.played <> pms.participated)
  ) then
    raise exception 'Oyuncu katılım kayıtları istatistiklerle uyuşmuyor.';
  end if;

  v_winning_side := case when v_score_a > v_score_b then 'A' when v_score_b > v_score_a then 'B' else null end;

  select md5(coalesce(string_agg(x, '|' order by x), '')) into v_source_hash
  from (
    select 'rule:' || v_rule.id::text || ':' || v_rule.winning_team_bonus::text || ':' || v_rule.goal_points::text || ':' || v_rule.assist_points::text || ':' || v_rule.captain_multiplier::text as x
    union all
    select 'score:' || mt.side || ':' || mt.score::text from public.match_teams mt where mt.match_id = p_match_id
    union all
    select 'stat:' || pms.player_id::text || ':' || pms.team_side || ':' || pms.participated::text || ':' || pms.goals::text || ':' || pms.assists::text
    from public.player_match_stats pms where pms.match_id = p_match_id
    union all
    select 'snap:' || s.id::text || ':' || s.version::text || ':' || s.is_complete::text || ':' || s.picks::text
    from public.fantasy_team_snapshots s
    where s.match_id = p_match_id
      and s.version = (select max(s2.version) from public.fantasy_team_snapshots s2 where s2.match_id = p_match_id and s2.user_id = s.user_id)
  ) as src;

  select * into v_existing from public.fantasy_score_calculations where match_id = p_match_id and status = 'published';
  if found and v_existing.source_hash = v_source_hash then
    return jsonb_build_object(
      'calculation_id', v_existing.id, 'version', v_existing.version, 'idempotent', true,
      'team_totals', v_existing.team_totals, 'calculated_at', v_existing.calculated_at
    );
  end if;

  update public.fantasy_score_calculations set status = 'superseded' where match_id = p_match_id and status = 'published';
  select coalesce(max(version), 0) + 1 into v_version from public.fantasy_score_calculations where match_id = p_match_id;

  insert into public.fantasy_score_calculations (
    league_id, season_id, match_id, scoring_rule_id, version, status, source_hash, breakdown, team_totals, calculated_by, calculated_at, published_at
  ) values (
    v_match.league_id, v_match.season_id, p_match_id, v_rule.id, v_version, 'published', v_source_hash, '{}'::jsonb, '{}'::jsonb, v_actor, now(), now()
  ) returning * into v_calc;

  for v_snapshot in
    select distinct on (s.user_id) s.id, s.user_id, s.fantasy_team_id, s.version, s.picks, s.captain_player_id, ft.status as team_status
    from public.fantasy_team_snapshots s
    join public.fantasy_teams ft on ft.id = s.fantasy_team_id
    where s.match_id = p_match_id and s.is_complete = true and ft.status = 'locked'
    order by s.user_id, s.version desc
  loop
    if jsonb_array_length(v_snapshot.picks) <> 7 then
      raise exception 'Kadro anlık görüntüsü yedi oyuncu içermiyor.';
    end if;

    v_team_total := 0;
    v_player_breakdown := '[]'::jsonb;

    for v_pick in
      select (e->>'player_id')::uuid as player_id, coalesce((e->>'is_captain')::boolean, false) as is_captain
      from jsonb_array_elements(v_snapshot.picks) as e
      order by coalesce((e->>'pick_order')::integer, 0)
    loop
      select * into v_player from public.players where id = v_pick.player_id;
      if not found then
        raise exception 'Kadrodaki oyuncu bulunamadı.';
      end if;

      select * into v_pms from public.player_match_stats where match_id = p_match_id and player_id = v_pick.player_id;
      if found then
        v_side := v_pms.team_side;
        v_participated := v_pms.participated;
        v_goals := case when v_pms.participated then v_pms.goals else 0 end;
        v_assists := case when v_pms.participated then v_pms.assists else 0 end;
      else
        v_side := null;
        v_participated := false;
        v_goals := 0;
        v_assists := 0;
      end if;

      v_winning_bonus := case when v_participated and v_winning_side is not null and v_side = v_winning_side then v_rule.winning_team_bonus else 0 end;
      v_goal_points := v_goals * v_rule.goal_points;
      v_assist_points := v_assists * v_rule.assist_points;
      v_base := v_winning_bonus + v_goal_points + v_assist_points;
      v_mult := case when v_pick.is_captain then v_rule.captain_multiplier else 1.0 end;
      v_final := round(v_base * v_mult, 2);

      insert into public.fantasy_player_scores (
        calculation_id, league_id, season_id, match_id, fantasy_team_id, user_id, player_id, is_captain,
        participated, winning_team, goals, assists, winning_bonus_points, goal_points, assist_points,
        base_points, captain_multiplier, final_points, details
      ) values (
        v_calc.id, v_match.league_id, v_match.season_id, p_match_id, v_snapshot.fantasy_team_id, v_snapshot.user_id, v_pick.player_id, v_pick.is_captain,
        v_participated, (v_participated and v_winning_side is not null and v_side = v_winning_side), v_goals, v_assists,
        v_winning_bonus, v_goal_points, v_assist_points, v_base, v_mult, v_final,
        jsonb_build_object(
          'player_name', v_player.full_name, 'team_side', v_side, 'participated', v_participated,
          'winning_team', (v_participated and v_winning_side is not null and v_side = v_winning_side),
          'goals', v_goals, 'assists', v_assists,
          'winning_bonus_points', v_winning_bonus, 'goal_points', v_goal_points, 'assist_points', v_assist_points,
          'base_points', v_base, 'captain_multiplier', v_mult, 'final_points', v_final
        )
      );

      v_player_breakdown := v_player_breakdown || jsonb_build_array(jsonb_build_object(
        'player_id', v_pick.player_id, 'player_name', v_player.full_name, 'position', v_player.position,
        'is_captain', v_pick.is_captain, 'team_side', v_side, 'participated', v_participated,
        'winning_team', (v_participated and v_winning_side is not null and v_side = v_winning_side),
        'goals', v_goals, 'assists', v_assists,
        'winning_bonus_points', v_winning_bonus, 'goal_points', v_goal_points, 'assist_points', v_assist_points,
        'base_points', v_base, 'captain_multiplier', v_mult, 'final_points', v_final
      ));

      v_team_total := v_team_total + v_final;
    end loop;

    v_team_totals := v_team_totals || jsonb_build_object(v_snapshot.user_id::text, v_team_total);
    v_team_breakdown := jsonb_build_object(
      'user_id', v_snapshot.user_id,
      'manager_name', (select full_name from public.profiles where id = v_snapshot.user_id),
      'fantasy_team_id', v_snapshot.fantasy_team_id,
      'snapshot_id', v_snapshot.id,
      'snapshot_version', v_snapshot.version,
      'captain_player_id', v_snapshot.captain_player_id,
      'total_points', v_team_total,
      'players', v_player_breakdown
    );
    v_teams_breakdown := v_teams_breakdown || jsonb_build_array(v_team_breakdown);
  end loop;

  update public.fantasy_score_calculations
  set breakdown = jsonb_build_object(
        'match_id', p_match_id,
        'week_number', v_match.week_number,
        'winning_side', v_winning_side,
        'score_a', v_score_a,
        'score_b', v_score_b,
        'rule', jsonb_build_object(
          'winning_team_bonus', v_rule.winning_team_bonus,
          'goal_points', v_rule.goal_points,
          'assist_points', v_rule.assist_points,
          'captain_multiplier', v_rule.captain_multiplier
        ),
        'teams', v_teams_breakdown
      ),
      team_totals = v_team_totals
  where id = v_calc.id;

  -- Rebuild weekly awards for this match.
  delete from public.weekly_awards where match_id = p_match_id;

  if v_winning_side is not null then
    select name into v_winning_team_name from public.match_teams where match_id = p_match_id and side = v_winning_side;
    insert into public.weekly_awards (league_id, season_id, match_id, award_type, value, details)
    values (
      v_match.league_id, v_match.season_id, p_match_id, 'weekly_champion',
      case when v_winning_side = 'A' then v_score_a else v_score_b end,
      jsonb_build_object('team_side', v_winning_side, 'team_name', v_winning_team_name, 'score_a', v_score_a, 'score_b', v_score_b)
    );
  end if;

  if v_team_totals <> '{}'::jsonb then
    select max(value::numeric) into v_max from jsonb_each_text(v_team_totals);
    insert into public.weekly_awards (league_id, season_id, match_id, award_type, user_id, value, details)
    select v_match.league_id, v_match.season_id, p_match_id, 'best_fantasy_manager', k.key::uuid, k.value::numeric,
           jsonb_build_object('manager_name', pr.full_name, 'points', k.value::numeric)
    from jsonb_each_text(v_team_totals) as k(key, value)
    join public.profiles pr on pr.id = k.key::uuid
    where k.value::numeric = v_max;

    select max(final_points) into v_max from public.fantasy_player_scores where calculation_id = v_calc.id and is_captain = true;
    if coalesce(v_max, 0) > 0 then
      insert into public.weekly_awards (league_id, season_id, match_id, award_type, user_id, player_id, value, details)
      select v_match.league_id, v_match.season_id, p_match_id, 'best_captain', fps.user_id, fps.player_id, fps.final_points,
             jsonb_build_object('manager_name', pr.full_name, 'player_name', pl.full_name, 'captain_points', fps.final_points, 'base_points', fps.base_points)
      from public.fantasy_player_scores fps
      join public.profiles pr on pr.id = fps.user_id
      join public.players pl on pl.id = fps.player_id
      where fps.calculation_id = v_calc.id and fps.is_captain = true and fps.final_points = v_max;
    end if;
  end if;

  select max(goals) into v_max_goals from public.player_match_stats where match_id = p_match_id and participated = true;
  if coalesce(v_max_goals, 0) > 0 then
    insert into public.weekly_awards (league_id, season_id, match_id, award_type, player_id, value, details)
    select v_match.league_id, v_match.season_id, p_match_id, 'top_scorer', pms.player_id, pms.goals,
           jsonb_build_object('player_name', pl.full_name, 'goals', pms.goals, 'assists', pms.assists, 'team_side', pms.team_side)
    from public.player_match_stats pms
    join public.players pl on pl.id = pms.player_id
    where pms.match_id = p_match_id and pms.participated = true and pms.goals = v_max_goals;
  end if;

  -- Most selected player across completed snapshots (latest version per manager).
  select count(*) into v_completed_teams
  from (
    select distinct on (s.user_id) s.user_id
    from public.fantasy_team_snapshots s
    join public.fantasy_teams ft on ft.id = s.fantasy_team_id
    where s.match_id = p_match_id and s.is_complete = true and ft.status = 'locked'
    order by s.user_id, s.version desc
  ) as teams;

  for v_p in select id from public.players where league_id = v_match.league_id loop
    select count(*) into v_selected
    from (
      select distinct on (s.user_id) s.picks
      from public.fantasy_team_snapshots s
      join public.fantasy_teams ft on ft.id = s.fantasy_team_id
      where s.match_id = p_match_id and s.is_complete = true and ft.status = 'locked'
      order by s.user_id, s.version desc
    ) as latest
    where exists (
      select 1 from jsonb_array_elements(latest.picks) as e where e->>'player_id' = v_p::text
    );
    if v_selected > 0 then
      v_selected_players := array_append(v_selected_players, v_p);
      v_selected_counts := array_append(v_selected_counts, v_selected);
      v_max_selected := greatest(v_max_selected, v_selected);
    end if;
  end loop;

  if v_max_selected > 0 then
    for i in 1 .. coalesce(array_length(v_selected_players, 1), 0) loop
      if v_selected_counts[i] = v_max_selected then
        insert into public.weekly_awards (league_id, season_id, match_id, award_type, player_id, value, details)
        select v_match.league_id, v_match.season_id, p_match_id, 'most_selected', v_selected_players[i], v_selected_counts[i],
               jsonb_build_object('player_name', pl.full_name, 'selections', v_selected_counts[i], 'completed_teams', v_completed_teams)
        from public.players pl where pl.id = v_selected_players[i];
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'calculation_id', v_calc.id, 'version', v_version, 'idempotent', false,
    'team_totals', v_team_totals, 'calculated_at', v_calc.calculated_at
  );
end;
$$;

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
        'Bu hafta ' || trim(to_char(v_total, 'FM999999990.##')) || ' puan kazandın. Tebrikler!',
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

create or replace function public.admin_recalculate_match(p_match_id uuid)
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
begin
  v_admin := public._require_admin();
  select * into v_match from public.matches where id = p_match_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status <> 'completed' then
    raise exception 'Sadece tamamlanmış maçların puanları yeniden hesaplanabilir.';
  end if;

  v_calc := public._calculate_match_scores(p_match_id);

  if coalesce((v_calc->>'idempotent')::boolean, false) then
    perform public._log_audit(
      v_admin.league_id, 'match.recalculated_no_change', 'match', p_match_id,
      v_match.week_number || '. hafta puanları yeniden hesaplandı; değişiklik yok.',
      jsonb_build_object('calculation', v_calc)
    );
    return v_calc || jsonb_build_object('message', 'Puanlar güncel. Değişiklik bulunmadı.');
  end if;

  for v_member in
    select lm.user_id from public.league_members lm
    join public.profiles pr on pr.id = lm.user_id and pr.status = 'active'
    where lm.league_id = v_admin.league_id and lm.is_active
  loop
    perform public._notify_user(
      v_member.user_id, v_admin.league_id, p_match_id, 'score_recalculated',
      'Puanlar Güncellendi',
      'Maç puanları yeniden hesaplandı. Güncel puanlarını kontrol et.',
      jsonb_build_object('match_id', p_match_id, 'screen', 'match', 'calculation_id', v_calc->>'calculation_id'),
      'recalc:' || (v_calc->>'calculation_id') || ':' || v_member.user_id::text
    );
  end loop;

  perform public._log_audit(
    v_admin.league_id, 'match.recalculated', 'match', p_match_id,
    v_match.week_number || '. hafta puanları yeniden hesaplandı.',
    jsonb_build_object('calculation', v_calc)
  );

  return v_calc || jsonb_build_object('message', 'Puanlar yeniden hesaplandı.');
end;
$$;

-- ---------------------------------------------------------------------------
-- Exceptional roster window re-opening. Every override is logged with a reason.
-- ---------------------------------------------------------------------------

create or replace function public.admin_reopen_roster(
  p_match_id uuid,
  p_new_deadline timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles;
  v_match public.matches;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  v_admin := public._require_admin();
  perform public.process_roster_deadlines();

  select * into v_match from public.matches where id = p_match_id and league_id = v_admin.league_id for update;
  if not found then
    raise exception 'Maç bulunamadı.';
  end if;
  if v_match.status not in ('scheduled', 'rosters_locked') then
    raise exception 'Kadro penceresi yalnızca istatistik girişi başlamadan önce yeniden açılabilir.';
  end if;
  if p_new_deadline is null or p_new_deadline <= now() then
    raise exception 'Yeni kadro son tarihi gelecekte olmalıdır.';
  end if;
  if p_new_deadline > v_match.match_date then
    raise exception 'Yeni kadro son tarihi maç başlangıcından sonra olamaz.';
  end if;
  if char_length(v_reason) < 10 then
    raise exception 'İstisnai açma için en az 10 karakterlik bir gerekçe girin.';
  end if;

  update public.matches
  set roster_deadline = p_new_deadline, status = 'scheduled', updated_at = now()
  where id = p_match_id;

  update public.fantasy_teams
  set status = case when status = 'submitted' then 'submitted' else 'draft' end,
      locked_at = null,
      updated_at = now()
  where match_id = p_match_id;

  perform public._notify_league(
    v_admin.league_id, p_match_id, 'roster_reopened', 'Kadro Penceresi Yeniden Açıldı',
    'Kadro penceresi yeniden açıldı. Yeni son tarih: ' || public._format_helsinki(p_new_deadline) || ' (Helsinki).',
    jsonb_build_object('match_id', p_match_id, 'screen', 'team', 'deadline', p_new_deadline),
    'roster_reopened:' || p_match_id::text || ':' || to_char(p_new_deadline at time zone 'Europe/Helsinki', 'YYYYMMDDHH24MI')
  );

  perform public._log_audit(
    v_admin.league_id, 'roster.reopened_override', 'match', p_match_id,
    v_match.week_number || '. hafta kadro penceresi istisnai olarak yeniden açıldı.',
    jsonb_build_object('old_deadline', v_match.roster_deadline, 'new_deadline', p_new_deadline, 'reason', v_reason, 'old_status', v_match.status)
  );

  return jsonb_build_object('match_id', p_match_id, 'roster_deadline', p_new_deadline, 'status', 'scheduled');
end;
$$;
