/**
 * Local demo seed for Baklava United FC.
 * Creates a demo administrator, four demo managers, renames placeholder players,
 * creates the next Friday match and saves complete fantasy squads.
 *
 * LOCAL ONLY. The script refuses to run against a hosted Supabase URL.
 * Demo password for every local account: Baklava!2026 (never use in production).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { addDays, format, parseISO } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { fail, loadEnvFile, requireEnv } from './lib/env';

const TIMEZONE = 'Europe/Helsinki';
const DEMO_PASSWORD = 'Baklava!2026';
const ADMIN_EMAIL = 'admin@baklava.test';
const ADMIN_NAME = 'Demo Yönetici';
const DEMO_MANAGERS = [
  { email: 'manager1@baklava.test', name: 'Demo Menajer Bir' },
  { email: 'manager2@baklava.test', name: 'Demo Menajer İki' },
  { email: 'manager3@baklava.test', name: 'Demo Menajer Üç' },
  { email: 'manager4@baklava.test', name: 'Demo Menajer Dört' },
];

// Real player names from the existing league roster (names only; no stats or positions).
const DEMO_PLAYER_NAMES = [
  'Burak G.', 'Emre E.', 'Berk T.', 'Cihat', 'Vuraldo',
  'Özer', 'Doğukan', 'Burak K.', 'M. Çağrı', 'Tolga',
  'Berkay', 'Mücahit', 'Çağrı', 'Ilkka', 'Hasan Ç.',
  'Eren', 'Mehmet Can', 'Arda', 'Furkan', 'Omer',
  'Ali Ko.', 'Umut', 'İsa', 'Can', 'Emre Y.',
];

// Previously generated demo names; also replace them on an existing local database.
const LEGACY_DEMO_PLAYER_NAMES = new Set([
  'Mehmet Kaya', 'Emre Demir', 'Tolga Şahin', 'Burak Yıldız', 'Can Aydın',
  'Serkan Çelik', 'Ozan Arslan', 'Kerem Koç', 'Mert Doğan', 'Ege Yalçın',
  'Alper Öztürk', 'Volkan Aslan', 'Hakan Kurt', 'Cem Özdemir', 'Deniz Bulut',
  'Yusuf Erdem', 'Baran Şen', 'Arda Güneş', 'Kaan Polat', 'Sinan Akgün',
  'Furkan Bozkurt', 'Berk Yüksel', 'Umut Karaca', 'Levent Aksoy', 'Onur Taş',
]);

async function findAuthUser(admin: SupabaseClient, email: string) {
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Kullanıcılar listelenemedi: ${error.message}`);
    const found = data.users.find((user) => (user.email ?? '').toLowerCase() === email.toLowerCase());
    if (found) return found;
    if (data.users.length < 200) return null;
    page += 1;
  }
}

async function ensureAuthUser(admin: SupabaseClient, email: string, fullName: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: DEMO_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (data.user) return data.user.id;
  const existing = await findAuthUser(admin, email);
  if (existing) return existing.id;
  throw new Error(`Auth kullanıcısı oluşturulamadı (${email}): ${error?.message ?? 'bilinmeyen hata'}`);
}

async function signIn(url: string, anonKey: string, email: string): Promise<SupabaseClient> {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
  if (error) throw new Error(`${email} giriş yapamadı: ${error.message}`);
  return client;
}

function nextDemoFriday(): Date {
  const now = Date.now();
  for (let offset = 1; offset <= 16; offset += 1) {
    const candidate = new Date(now + offset * 86400000);
    if (formatInTimeZone(candidate, TIMEZONE, 'i') !== '5') continue;
    const localDate = formatInTimeZone(candidate, TIMEZONE, 'yyyy-MM-dd');
    const matchDate = fromZonedTime(`${localDate}T21:00:00`, TIMEZONE);
    const thursday = format(addDays(parseISO(localDate), -1), 'yyyy-MM-dd');
    const deadline = fromZonedTime(`${thursday}T15:00:00`, TIMEZONE);
    if (matchDate.getTime() > now && deadline.getTime() > now + 5 * 60000) return matchDate;
  }
  throw new Error('Uygun bir sonraki Cuma maç tarihi bulunamadı.');
}

async function main() {
  loadEnvFile();
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim() || '';
  if (!url) fail('EXPO_PUBLIC_SUPABASE_URL tanımlı değil. Önce .env dosyasını doldurun.');
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    fail('Supabase URL geçersiz.');
  }
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    fail('seed:local yalnızca yerel Supabase (127.0.0.1 / localhost) için çalışır. Hosted bir projede demo veri oluşturmayı reddetti.');
  }
  const anonKey = requireEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY');
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');

  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: league, error: leagueError } = await service.from('leagues').select('id, name').eq('slug', 'baklava-united-fc').maybeSingle();
  if (leagueError) throw new Error(leagueError.message);
  if (!league) throw new Error('Lig bulunamadı. Önce migration’ları uygulayın.');

  const { data: season, error: seasonError } = await service
    .from('seasons')
    .select('id, name')
    .eq('league_id', league.id)
    .eq('is_active', true)
    .maybeSingle();
  if (seasonError) throw new Error(seasonError.message);
  if (!season) throw new Error('Aktif sezon bulunamadı.');

  // 1) Demo administrator.
  const adminId = await ensureAuthUser(service, ADMIN_EMAIL, ADMIN_NAME);
  const { data: existingAdmin, error: adminError } = await service
    .from('profiles')
    .select('id, email, role')
    .eq('league_id', league.id)
    .eq('role', 'admin')
    .eq('status', 'active')
    .maybeSingle();
  if (adminError) throw new Error(adminError.message);
  if (existingAdmin && existingAdmin.id !== adminId) {
    throw new Error(`Bu ligde farklı bir yönetici hesabı var (${existingAdmin.email}). seed:local temiz bir yerel veritabanında veya kendi demo hesabıyla çalışır.`);
  }
  if (!existingAdmin) {
    const { error } = await service.rpc('bootstrap_initial_admin', {
      p_user_id: adminId,
      p_league_id: league.id,
      p_full_name: ADMIN_NAME,
      p_player_id: null,
    });
    if (error) throw new Error(`Demo yönetici atanamadı: ${error.message}`);
  }
  const adminClient = await signIn(url, anonKey, ADMIN_EMAIL);

  // 2) Rename placeholder players with realistic demo names (keeps positions and jersey numbers).
  const { data: initialPlayers, error: playersError } = await service
    .from('players')
    .select('*')
    .eq('league_id', league.id)
    .order('jersey_number', { ascending: true, nullsFirst: false });
  if (playersError) throw new Error(playersError.message);
  const placeholders = (initialPlayers ?? []).filter((player) => {
    const currentName = player.full_name as string;
    return /^Oyuncu \d+$/.test(currentName) || LEGACY_DEMO_PLAYER_NAMES.has(currentName);
  });
  let renamed = 0;
  for (let index = 0; index < placeholders.length && index < DEMO_PLAYER_NAMES.length; index += 1) {
    const player = placeholders[index] as Record<string, unknown>;
    const fullName = DEMO_PLAYER_NAMES[index];
    const { error } = await adminClient.rpc('admin_upsert_player', {
      p_player_id: player.id,
      p_full_name: fullName,
      p_short_name: fullName,
      p_jersey_number: player.jersey_number,
      p_position: player.position,
      p_photo_url: player.photo_url,
      p_bio: player.bio,
      p_is_active: true,
    });
    if (error) throw new Error(`Futbolcu güncellenemedi (${player.full_name}): ${error.message}`);
    renamed += 1;
  }

  // 3) Demo managers: invitation -> signup -> redeem.
  const participants: Array<{ email: string; name: string; client: SupabaseClient }> = [{ email: ADMIN_EMAIL, name: ADMIN_NAME, client: adminClient }];
  for (const manager of DEMO_MANAGERS) {
    const userId = await ensureAuthUser(service, manager.email, manager.name);
    const { data: profile, error: profileError } = await service.from('profiles').select('id, role, league_id, player_id').eq('id', userId).maybeSingle();
    if (profileError) throw new Error(profileError.message);
    if (!profile) throw new Error(`${manager.email} profili bulunamadı.`);

    if (profile.league_id === league.id) {
      participants.push({ email: manager.email, name: manager.name, client: await signIn(url, anonKey, manager.email) });
      continue;
    }

    const nowIso = new Date().toISOString();
    const { data: existingInvite, error: inviteLookupError } = await service
      .from('invitations')
      .select('*')
      .eq('league_id', league.id)
      .eq('email', manager.email)
      .eq('status', 'pending')
      .gt('expires_at', nowIso)
      .maybeSingle();
    if (inviteLookupError) throw new Error(inviteLookupError.message);

    let invitation = existingInvite as { code: string } | null;
    if (!invitation) {
      const { data: linkedProfiles, error: linkedError } = await service.from('profiles').select('player_id').eq('league_id', league.id).not('player_id', 'is', null);
      if (linkedError) throw new Error(linkedError.message);
      const { data: pendingInvites, error: pendingError } = await service.from('invitations').select('player_id').eq('league_id', league.id).eq('status', 'pending').gt('expires_at', nowIso);
      if (pendingError) throw new Error(pendingError.message);
      const usedPlayerIds = new Set<string>([
        ...((linkedProfiles ?? []).map((row) => row.player_id as string).filter(Boolean)),
        ...((pendingInvites ?? []).map((row) => row.player_id as string).filter(Boolean)),
      ]);
      const { data: freePlayers, error: freeError } = await service
        .from('players')
        .select('id, full_name')
        .eq('league_id', league.id)
        .eq('is_active', true)
        .order('jersey_number', { ascending: true, nullsFirst: false });
      if (freeError) throw new Error(freeError.message);
      const freePlayer = (freePlayers ?? []).find((player) => !usedPlayerIds.has(player.id as string));
      if (!freePlayer) throw new Error(`Davet edilebilecek boş futbolcu kalmadı (${manager.email}).`);
      const { data: createdInvite, error: createInviteError } = await adminClient.rpc('admin_create_invitation', {
        p_player_id: freePlayer.id,
        p_email: manager.email,
        p_role: 'manager',
        p_expires_in_days: 14,
      });
      if (createInviteError) throw new Error(`Davet oluşturulamadı (${manager.email}): ${createInviteError.message}`);
      invitation = createdInvite as { code: string };
    }

    const managerClient = await signIn(url, anonKey, manager.email);
    if (profile.role === 'invited') {
      const { error: redeemError } = await managerClient.rpc('redeem_invitation', {
        p_code: invitation.code,
        p_full_name: manager.name,
      });
      if (redeemError) throw new Error(`Davet kullanılamadı (${manager.email}): ${redeemError.message}`);
    }
    participants.push({ email: manager.email, name: manager.name, client: managerClient });
  }

  // 4) Match for the next open Friday.
  const { data: matchRows, error: matchesError } = await service
    .from('matches')
    .select('id, week_number, status, match_date')
    .eq('season_id', season.id)
    .order('match_date', { ascending: false });
  if (matchesError) throw new Error(matchesError.message);
  const openMatch = (matchRows ?? []).find((match) => ['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'].includes(match.status as string));
  let matchId: string;
  if (openMatch) {
    matchId = openMatch.id as string;
  } else {
    const matchDate = nextDemoFriday();
    const maxWeek = (matchRows ?? []).reduce((max, match) => Math.max(max, Number(match.week_number) || 0), 0);
    const { data: createdMatch, error: createMatchError } = await adminClient.rpc('admin_create_match', {
      p_season_id: season.id,
      p_week_number: maxWeek + 1,
      p_match_date: matchDate.toISOString(),
      p_team_a_name: 'Boğaziçi FK',
      p_team_b_name: 'Moda SK',
      p_notes: 'Yerel demo maçı',
    });
    if (createMatchError) throw new Error(`Demo maç oluşturulamadı: ${createMatchError.message}`);
    matchId = (createdMatch as { id: string }).id;
  }

  // 5) Save complete demo squads (7 players + 1 captain, duplicate picks across managers allowed).
  const { data: activePlayers, error: activePlayersError } = await service
    .from('players')
    .select('id, full_name, position')
    .eq('league_id', league.id)
    .eq('is_active', true)
    .order('jersey_number', { ascending: true, nullsFirst: false });
  if (activePlayersError) throw new Error(activePlayersError.message);
  const allPlayers = (activePlayers ?? []).map((player) => ({ id: player.id as string, position: player.position as string }));
  const byPosition = (position: string) => allPlayers.filter((player) => player.position === position).map((player) => player.id);
  const positionPlan: Array<{ position: string; count: number }> = [
    { position: 'GK', count: 1 },
    { position: 'DEF', count: 3 },
    { position: 'MID', count: 2 },
    { position: 'FWD', count: 1 },
  ];
  let squadsSaved = 0;
  if (allPlayers.length >= 7) {
    for (let index = 0; index < participants.length; index += 1) {
      const participant = participants[index];
      // Balanced demo squad (1 GK, 3 DEF, 2 MID, 1 FWD); positions are still visual only in the rules.
      const ids: string[] = [];
      for (const plan of positionPlan) {
        const group = byPosition(plan.position);
        for (let k = 0; k < plan.count && group.length > 0; k += 1) {
          const candidate = group[(index * 2 + k) % group.length];
          if (!ids.includes(candidate)) ids.push(candidate);
        }
      }
      for (const player of allPlayers) {
        if (ids.length >= 7) break;
        if (!ids.includes(player.id)) ids.push(player.id);
      }
      ids.length = 7;
      const captain = ids[(index + 1) % 7];
      const { error } = await participant.client.rpc('save_fantasy_team', {
        p_match_id: matchId,
        p_player_ids: ids,
        p_captain_id: captain,
        p_submit: true,
      });
      if (error) {
        console.warn(`Uyarı: ${participant.email} kadrosu kaydedilemedi: ${error.message}`);
      } else {
        squadsSaved += 1;
      }
    }
  }

  console.log('\nYerel demo verileri hazır (yalnızca geliştirme).');
  console.log(`  Lig          : ${league.name}`);
  console.log(`  Sezon        : ${season.name}`);
  console.log(`  Yeniden adlandırılan futbolcu: ${renamed}`);
  console.log(`  Demo maç     : ${matchId}`);
  console.log(`  Kaydedilen kadro: ${squadsSaved}/${participants.length}`);
  console.log('\nDemo hesapları (yerel Supabase, şifre hepsi için: Baklava!2026):');
  console.log(`  Yönetici : ${ADMIN_EMAIL}`);
  for (const manager of DEMO_MANAGERS) console.log(`  Oyuncu   : ${manager.email}`);
  console.log('\nBu hesaplar yalnızca yerel test içindir. Üretimde kullanmayın.\n');
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
