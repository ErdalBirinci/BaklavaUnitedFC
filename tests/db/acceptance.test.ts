/**
 * End-to-end database acceptance tests against local Supabase.
 * Requires the local stack: npm run db:start && npm run db:reset
 * Creates an isolated test league, runs the full match/scoring/security flow, then cleans up.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { addDays, format, parseISO } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { loadEnvFile } from '../../scripts/lib/env';

const TIMEZONE = 'Europe/Helsinki';
const PASSWORD = 'Test!Pass12345';

let db: Client;
let service: SupabaseClient;
let anon: SupabaseClient;
let admin: SupabaseClient;
let managerA: SupabaseClient;
let managerB: SupabaseClient;
let managerC: SupabaseClient;

let url = '';
let anonKey = '';
let serviceKey = '';
let leagueId = '';
let seasonId = '';
let adminId = '';
let managerAId = '';
let managerBId = '';
let managerCId = '';
let match1Id = '';
let match2Id = '';
let teamA1Id = '';
let teamB1Id = '';
let calculationV1Id = '';
let calculationV2Id = '';
const createdUserIds: string[] = [];
const players: Array<{ id: string; full_name: string; jersey_number: number; position: string }> = [];

const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
const adminEmail = `baklava-db-admin-${suffix}@example.com`;
const managerAEmail = `baklava-db-a-${suffix}@example.com`;
const managerBEmail = `baklava-db-b-${suffix}@example.com`;
const managerCEmail = `baklava-db-c-${suffix}@example.com`;

async function rpcOk<T = Record<string, unknown>>(client: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} başarısız: ${error.message}`);
  return data as T;
}

async function rpcExpectError(client: SupabaseClient, fn: string, args?: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  expect(error, `${fn} hata vermeliydi (veri: ${JSON.stringify(data)})`).not.toBeNull();
  return error!;
}

async function signIn(email: string): Promise<SupabaseClient> {
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`Giriş başarısız (${email}): ${error.message}`);
  return client;
}

async function createTestUser(email: string, fullName: string): Promise<string> {
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) throw new Error(`Kullanıcı oluşturulamadı (${email}): ${error?.message ?? 'bilinmeyen hata'}`);
  createdUserIds.push(data.user.id);
  return data.user.id;
}

function futureFridays(count: number): Date[] {
  const now = Date.now();
  const result: Date[] = [];
  for (let offset = 1; offset <= 40 && result.length < count; offset += 1) {
    const candidate = new Date(now + offset * 86400000);
    if (formatInTimeZone(candidate, TIMEZONE, 'i') !== '5') continue;
    const localDate = formatInTimeZone(candidate, TIMEZONE, 'yyyy-MM-dd');
    const matchDate = fromZonedTime(`${localDate}T21:00:00`, TIMEZONE);
    const thursday = format(addDays(parseISO(localDate), -1), 'yyyy-MM-dd');
    const deadline = fromZonedTime(`${thursday}T15:00:00`, TIMEZONE);
    if (matchDate.getTime() > now && deadline.getTime() > now + 10 * 60000) result.push(matchDate);
  }
  if (result.length < count) throw new Error('Yeterli sayıda uygun Cuma tarihi bulunamadı.');
  return result;
}

async function setDeadlineInPast(matchId: string, minutes = 1): Promise<void> {
  await db.query(`update public.matches set roster_deadline = now() - make_interval(mins => $2) where id = $1`, [matchId, minutes]);
}

async function saveTeam(client: SupabaseClient, matchId: string, ids: string[], captainId: string | null, submit: boolean) {
  return client.rpc('save_fantasy_team', { p_match_id: matchId, p_player_ids: ids, p_captain_id: captainId, p_submit: submit });
}

beforeAll(async () => {
  loadEnvFile();
  url = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').trim();
  anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const dbUrl = (process.env.SUPABASE_DB_URL ?? '').trim();
  if (!url || !anonKey || !serviceKey || !dbUrl) {
    throw new Error('DB testleri için EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY ve SUPABASE_DB_URL gerekli. .env dosyasını doldurun.');
  }
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url)) {
    throw new Error('DB kabul testleri yalnızca yerel Supabase adresine karşı çalıştırılabilir; hosted projeye zarar vermemek için durduruldu.');
  }

  db = new Client({ connectionString: dbUrl });
  await db.connect();
  service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Isolated league fixtures (baseline league is untouched).
  const leagueRes = await db.query(
    `insert into public.leagues (name, slug, description, is_active) values ($1, $2, $3, true) returning id`,
    [`DB Test Ligi ${suffix}`, `db-test-${suffix}`, 'Otomatik kabul testi'],
  );
  leagueId = leagueRes.rows[0].id as string;
  await db.query(`insert into public.league_settings (league_id, notifications_enabled) values ($1, true)`, [leagueId]);
  const seasonRes = await db.query(
    `insert into public.seasons (league_id, name, starts_on, ends_on, is_active) values ($1, $2, '2026-01-01', '2027-12-31', true) returning id`,
    [leagueId, `Test Sezonu ${suffix}`],
  );
  seasonId = seasonRes.rows[0].id as string;
  await db.query(`insert into public.scoring_rules (league_id, season_id) values ($1, $2)`, [leagueId, seasonId]);

  const positions = ['GK', 'GK', 'GK', ...Array(7).fill('DEF'), ...Array(8).fill('MID'), ...Array(8).fill('FWD')];
  for (let i = 0; i < 26; i += 1) {
    const playerRes = await db.query(
      `insert into public.players (league_id, full_name, short_name, jersey_number, position, is_active)
       values ($1, $2, $3, $4, $5, true) returning id, full_name, jersey_number, position`,
      [leagueId, `Test Oyuncu ${String(i + 1).padStart(2, '0')}`, `Oyuncu ${i + 1}`, i + 1, positions[i]],
    );
    players.push(playerRes.rows[0]);
  }

  adminId = await createTestUser(adminEmail, 'Test Yönetici');
  managerAId = await createTestUser(managerAEmail, 'Test Menajer A');
  managerBId = await createTestUser(managerBEmail, 'Test Menajer B');
  managerCId = await createTestUser(managerCEmail, 'Test Menajer C');

  const boot = await service.rpc('bootstrap_initial_admin', {
    p_user_id: adminId,
    p_league_id: leagueId,
    p_full_name: 'Test Yönetici',
    p_player_id: players[0].id,
  });
  if (boot.error) throw new Error(`Admin bootstrap başarısız: ${boot.error.message}`);

  admin = await signIn(adminEmail);
  managerA = await signIn(managerAEmail);
  managerB = await signIn(managerBEmail);
  managerC = await signIn(managerCEmail);

  const managers = [
    { id: managerAId, client: managerA, email: managerAEmail, playerId: players[1].id, name: 'Test Menajer A' },
    { id: managerBId, client: managerB, email: managerBEmail, playerId: players[2].id, name: 'Test Menajer B' },
    { id: managerCId, client: managerC, email: managerCEmail, playerId: players[3].id, name: 'Test Menajer C' },
  ];
  for (const manager of managers) {
    await db.query(
      `update public.profiles set league_id = $1, player_id = $2, full_name = $3, role = 'manager', status = 'active' where id = $4`,
      [leagueId, manager.playerId, manager.name, manager.id],
    );
    await db.query(
      `insert into public.league_members (league_id, user_id, role, is_active) values ($1, $2, 'manager', true)`,
      [leagueId, manager.id],
    );
  }
});

afterAll(async () => {
  try {
    if (service) {
      for (const id of createdUserIds) {
        try {
          await service.auth.admin.deleteUser(id);
        } catch {
          // Best effort cleanup.
        }
      }
    }
    if (db && leagueId) {
      await db.query(`delete from public.audit_logs where league_id = $1`, [leagueId]);
      await db.query(`delete from public.leagues where id = $1`, [leagueId]);
    }
    if (db) await db.end();
  } catch {
    // Never mask test failures with cleanup errors.
  }
});

describe('Baklava United FC — kabul ve güvenlik testleri', () => {
  it('güvenlik: anon erişimi yoktur; yetkisiz doğrudan yazma ve RPC denemeleri engellenir', async () => {
    // Anonymous cannot read private league data or call member RPCs.
    const anonPlayers = await anon.from('players').select('*').eq('league_id', leagueId);
    expect(anonPlayers.error !== null || (anonPlayers.data ?? []).length === 0).toBe(true);
    const anonHome = await anon.rpc('get_home_dashboard');
    expect(anonHome.error).not.toBeNull();
    const anonApprove = await anon.rpc('admin_approve_match', { p_match_id: '00000000-0000-0000-0000-000000000000' });
    expect(anonApprove.error).not.toBeNull();

    // A regular manager cannot elevate their own role directly.
    const roleUpdate = await managerA.from('profiles').update({ role: 'admin' }).eq('id', managerAId).select();
    expect(roleUpdate.error).not.toBeNull();
    const roleCheck = await db.query(`select role from public.profiles where id = $1`, [managerAId]);
    expect(roleCheck.rows[0].role).toBe('manager');

    // A manager cannot modify player pool data or insert rows directly.
    const playerUpdate = await managerA.from('players').update({ full_name: 'Hacklenmiş Oyuncu' }).eq('id', players[0].id).select();
    expect(playerUpdate.error).not.toBeNull();
    const playerCheck = await db.query(`select full_name from public.players where id = $1`, [players[0].id]);
    expect(playerCheck.rows[0].full_name).toBe('Test Oyuncu 01');

    const directNotification = await managerA.from('notifications').insert({ league_id: leagueId, user_id: managerAId, type: 'admin', title: 'Sahte', body: 'Sahte' });
    expect(directNotification.error).not.toBeNull();

    // A manager cannot call admin RPCs or bootstrap.
    await rpcExpectError(managerA, 'admin_set_member_active', { p_user_id: managerBId, p_active: false });
    await rpcExpectError(managerA, 'admin_set_member_role', { p_user_id: managerAId, p_role: 'admin' });
    await rpcExpectError(managerA, 'admin_update_league_settings', { p_name: 'Ele Geçirildi', p_description: null, p_notifications_enabled: true });
    await rpcExpectError(managerA, 'bootstrap_initial_admin', { p_user_id: managerAId, p_league_id: leagueId, p_full_name: 'Sahte Yönetici', p_player_id: null });

    // Audit log is readable only by administrators.
    const managerAudit = await managerA.from('audit_logs').select('*').eq('league_id', leagueId);
    expect(managerAudit.error !== null || (managerAudit.data ?? []).length === 0).toBe(true);
  });

  it('rol yönetimi ve işlem geçmişi çalışır; son yönetici düşürülemez', async () => {
    // Non-admin cannot change roles.
    await rpcExpectError(managerA, 'admin_set_member_role', { p_user_id: managerCId, p_role: 'admin' });

    // Admin promotes manager C with audit, then cannot demote themselves, then demotes C back.
    const promoted = await rpcOk(admin, 'admin_set_member_role', { p_user_id: managerCId, p_role: 'admin' });
    expect(promoted.role).toBe('admin');
    const promotedCheck = await db.query(`select role from public.profiles where id = $1`, [managerCId]);
    expect(promotedCheck.rows[0].role).toBe('admin');

    const selfDemote = await admin.rpc('admin_set_member_role', { p_user_id: adminId, p_role: 'manager' });
    expect(selfDemote.error).not.toBeNull();
    expect(selfDemote.error?.message ?? '').toContain('Kendi yönetici');

    const demoted = await rpcOk(admin, 'admin_set_member_role', { p_user_id: managerCId, p_role: 'manager' });
    expect(demoted.role).toBe('manager');

    const logs = await db.query(
      `select action, summary, details from public.audit_logs where league_id = $1 order by created_at asc`,
      [leagueId],
    );
    const actions = logs.rows.map((row) => row.action as string);
    expect(actions).toContain('league.bootstrapped');
    expect(actions).toContain('member.role_changed');
    expect(actions.filter((action) => action === 'member.role_changed').length).toBeGreaterThanOrEqual(1);
  });

  it('maç oluşturma, kadro doğrulamaları, çoklu yönetici aynı futbolcuyu seçebilir ve kilit öncesi gizlilik korunur', async () => {
    const [friday1, friday2] = futureFridays(2);

    const created1 = await rpcOk<{ id: string; status: string; roster_deadline: string }>(admin, 'admin_create_match', {
      p_season_id: seasonId,
      p_week_number: 1,
      p_match_date: friday1.toISOString(),
      p_team_a_name: 'Test Takım A',
      p_team_b_name: 'Test Takım B',
      p_notes: 'Baklava DB test hafta 1',
    });
    match1Id = created1.id;
    expect(created1.status).toBe('scheduled');
    // Deadline is Thursday 15:00 Helsinki, before Friday kickoff.
    expect(new Date(created1.roster_deadline).getTime()).toBeLessThan(friday1.getTime());
    expect(formatInTimeZone(new Date(created1.roster_deadline), TIMEZONE, 'i HH:mm')).toBe('4 15:00');

    const created2 = await rpcOk<{ id: string }>(admin, 'admin_create_match', {
      p_season_id: seasonId,
      p_week_number: 2,
      p_match_date: friday2.toISOString(),
      p_team_a_name: 'Test Takım A',
      p_team_b_name: 'Test Takım B',
      p_notes: 'Baklava DB test hafta 2',
    });
    match2Id = created2.id;

    // Duplicate week is rejected.
    await rpcExpectError(admin, 'admin_create_match', {
      p_season_id: seasonId,
      p_week_number: 1,
      p_match_date: friday2.toISOString(),
      p_team_a_name: 'X',
      p_team_b_name: 'Y',
      p_notes: null,
    });

    // New-match notifications were created for members.
    const newMatchNotifications = await db.query(
      `select count(*)::int as c from public.notifications where match_id = $1 and type = 'new_match' and user_id = $2`,
      [match1Id, managerAId],
    );
    expect(newMatchNotifications.rows[0].c).toBe(1);

    const p = players.map((player) => player.id);

    // Draft save with fewer than 7 players works.
    const draft = await rpcOk(managerA, 'save_fantasy_team', { p_match_id: match1Id, p_player_ids: p.slice(0, 3), p_captain_id: p[0], p_submit: false });
    expect(draft.team_status ?? draft.status).toBeDefined();
    const draftCheck = await db.query(
      `select ft.status, count(fp.id)::int as picks from public.fantasy_teams ft join public.fantasy_picks fp on fp.fantasy_team_id = ft.id where ft.match_id = $1 and ft.user_id = $2 group by ft.status`,
      [match1Id, managerAId],
    );
    expect(draftCheck.rows[0].status).toBe('draft');
    expect(draftCheck.rows[0].picks).toBe(3);

    // Validation errors never silently change a submitted team.
    const dup = await saveTeam(managerA, match1Id, [p[0], p[0], p[2], p[3], p[4], p[5], p[6]], p[0], true);
    expect(dup.error?.message ?? '').toContain('birden fazla');
    const tooMany = await saveTeam(managerA, match1Id, p.slice(0, 8), p[0], true);
    expect(tooMany.error).not.toBeNull();
    const six = await saveTeam(managerA, match1Id, p.slice(0, 6), p[0], true);
    expect(six.error?.message ?? '').toContain('tam 7');
    const noCaptain = await saveTeam(managerA, match1Id, p.slice(0, 7), null, true);
    expect(noCaptain.error?.message ?? '').toContain('kaptan');
    const badCaptain = await saveTeam(managerA, match1Id, p.slice(0, 7), p[7], true);
    expect(badCaptain.error?.message ?? '').toContain('Kaptan');

    // Complete team A (p0..p6, captain p0 for now).
    const teamA1 = await rpcOk(managerA, 'save_fantasy_team', { p_match_id: match1Id, p_player_ids: p.slice(0, 7), p_captain_id: p[0], p_submit: true });
    expect(teamA1).toBeTruthy();
    // Complete team B (p1..p7, captain p2) — overlaps heavily with A; cross-user duplicates are allowed.
    const teamB1 = await rpcOk(managerB, 'save_fantasy_team', { p_match_id: match1Id, p_player_ids: p.slice(1, 8), p_captain_id: p[2], p_submit: true });
    expect(teamB1).toBeTruthy();
    // Autosave keeps an already submitted team submitted and can change the captain.
    const autosaved = await rpcOk<{ status: string; pick_count: number }>(managerA, 'autosave_fantasy_team', {
      p_match_id: match1Id,
      p_player_ids: p.slice(0, 7),
      p_captain_id: p[1],
    });
    expect(autosaved.status).toBe('submitted');
    expect(autosaved.pick_count).toBe(7);
    const autoCaptain = await db.query(
      `select fp.player_id from public.fantasy_picks fp join public.fantasy_teams ft on ft.id = fp.fantasy_team_id where ft.match_id = $1 and ft.user_id = $2 and fp.is_captain = true`,
      [match1Id, managerAId],
    );
    expect(autoCaptain.rows).toHaveLength(1);
    expect(autoCaptain.rows[0].player_id).toBe(p[1]);
    // Autosaving an incomplete squad downgrades a submitted team to draft.
    const partial = await rpcOk<{ status: string; pick_count: number }>(managerA, 'autosave_fantasy_team', {
      p_match_id: match1Id,
      p_player_ids: p.slice(1, 7),
      p_captain_id: p[1],
    });
    expect(partial.status).toBe('draft');
    expect(partial.pick_count).toBe(6);
    // Confirming the complete squad again makes it submitted for the later lock test.
    const restored = await saveTeam(managerA, match1Id, p.slice(0, 7), p[1], true);
    expect(restored.error).toBeNull();
    const quickCaptain = await rpcOk<{ captain_id: string }>(managerA, 'set_fantasy_captain', {
      p_match_id: match1Id,
      p_player_id: p[0],
    });
    expect(quickCaptain.captain_id).toBe(p[0]);

    // The 1-hour deadline reminder is created once for open matches.
    await db.query(`update public.matches set roster_deadline = now() + interval '50 minutes' where id = $1`, [match1Id]);
    await rpcOk(managerA, 'process_roster_deadlines');
    await rpcOk(managerA, 'process_roster_deadlines');
    const oneHourNotices = await db.query(
      `select count(*)::int as c from public.notifications where match_id = $1 and user_id = $2 and type = 'deadline_reminder' and title = 'Kadro Kilidine Son 1 Saat'`,
      [match1Id, managerAId],
    );
    expect(oneHourNotices.rows[0].c).toBe(1);

    // Team C stays an incomplete draft (5 players, no submit).
    const draftC = await saveTeam(managerC, match1Id, p.slice(0, 5), p[0], false);
    expect(draftC.error).toBeNull();

    const teamIds = await db.query(
      `select user_id, id, status from public.fantasy_teams where match_id = $1 order by user_id`,
      [match1Id],
    );
    teamA1Id = teamIds.rows.find((row) => row.user_id === managerAId)?.id as string;
    teamB1Id = teamIds.rows.find((row) => row.user_id === managerBId)?.id as string;
    expect(teamIds.rows.find((row) => row.user_id === managerAId)?.status).toBe('submitted');
    expect(teamIds.rows.find((row) => row.user_id === managerBId)?.status).toBe('submitted');

    // Before lock: rival cannot read A's team, picks or snapshots.
    const rivalTeams = await managerB.from('fantasy_teams').select('user_id, id').eq('match_id', match1Id);
    expect(rivalTeams.error).toBeNull();
    expect((rivalTeams.data ?? []).every((row) => row.user_id === managerBId)).toBe(true);
    expect((rivalTeams.data ?? []).some((row) => row.user_id === managerAId)).toBe(false);

    const rivalPicks = await managerB.from('fantasy_picks').select('fantasy_team_id');
    expect(rivalPicks.error).toBeNull();
    expect((rivalPicks.data ?? []).some((row) => row.fantasy_team_id === teamA1Id)).toBe(false);

    const rivalSnapshots = await managerB.from('fantasy_team_snapshots').select('id').eq('match_id', match1Id);
    expect(rivalSnapshots.error).toBeNull();
    expect(rivalSnapshots.data ?? []).toHaveLength(0);

    const rivalRevealed = await managerB.from('v_revealed_fantasy_teams').select('*').eq('match_id', match1Id);
    expect(rivalRevealed.error).toBeNull();
    expect(rivalRevealed.data ?? []).toHaveLength(0);

    // Admin can see all teams; manager cannot modify locked/other users' teams.
    const adminTeams = await admin.from('fantasy_teams').select('id').eq('match_id', match1Id);
    expect(adminTeams.error).toBeNull();
    expect((adminTeams.data ?? []).length).toBe(3);

    const directInsert = await managerB.from('fantasy_teams').insert({ league_id: leagueId, season_id: seasonId, match_id: match2Id, user_id: managerBId, status: 'submitted' });
    expect(directInsert.error).not.toBeNull();
    const directPicks = await managerB.from('fantasy_picks').insert({ fantasy_team_id: teamA1Id, player_id: p[10], is_captain: false, pick_order: 6 });
    expect(directPicks.error).not.toBeNull();

    // A manager cannot write official statistics directly.
    const directStats = await managerB.from('player_match_stats').insert({ match_id: match1Id, player_id: p[7], team_side: 'B', participated: true, goals: 1, assists: 0 });
    expect(directStats.error).not.toBeNull();
  });

  it('kadro kilidi, değişmez anlık görüntü, eşzamanlı açığa çıkma ve kilitli kadro koruması', async () => {
    const p = players.map((player) => player.id);

    // Simulate Thursday 15:00 passing and run the automatic lock.
    await setDeadlineInPast(match1Id);
    const processed = await rpcOk<{ locked_matches: number }>(managerA, 'process_roster_deadlines');
    expect(processed.locked_matches).toBeGreaterThanOrEqual(1);

    const matchRow = await db.query(`select status from public.matches where id = $1`, [match1Id]);
    expect(matchRow.rows[0].status).toBe('rosters_locked');

    const teams = await db.query(`select user_id, status, locked_at from public.fantasy_teams where match_id = $1`, [match1Id]);
    expect(teams.rows.find((row) => row.user_id === managerAId)?.status).toBe('locked');
    expect(teams.rows.find((row) => row.user_id === managerBId)?.status).toBe('locked');
    expect(teams.rows.find((row) => row.user_id === managerCId)?.status).toBe('incomplete');
    expect(teams.rows.every((row) => row.locked_at !== null)).toBe(true);

    const snaps = await db.query(`select user_id, version, is_complete, jsonb_array_length(picks) as pick_count from public.fantasy_team_snapshots where match_id = $1 order by user_id`, [match1Id]);
    expect(snaps.rows).toHaveLength(3);
    for (const snap of snaps.rows) {
      expect(snap.version).toBe(1);
      expect(snap.pick_count).toBe(snap.user_id === managerCId ? 5 : 7);
      expect(snap.is_complete).toBe(snap.user_id !== managerCId);
    }

    // Incomplete team gets no snapshot points and is excluded from revealed complete teams.
    const revealed = await managerB.from('v_revealed_fantasy_teams').select('*').eq('match_id', match1Id);
    expect(revealed.error).toBeNull();
    const revealedRows = (revealed.data ?? []) as Array<{ user_id: string; picks_detail: Array<Record<string, unknown>> }>;
    expect(revealedRows).toHaveLength(2);
    expect(revealedRows.map((row) => row.user_id).sort()).toEqual([managerAId, managerBId].sort());
    expect(revealedRows.every((row) => row.picks_detail.length === 7)).toBe(true);

    // After lock, active members can read complete snapshots (A and B) but never the incomplete snapshot (C).
    const rivalSnaps = await managerB.from('fantasy_team_snapshots').select('user_id').eq('match_id', match1Id);
    expect(rivalSnaps.error).toBeNull();
    const snapUsers = (rivalSnaps.data ?? []).map((row) => row.user_id as string);
    expect(snapUsers).toContain(managerAId);
    expect(snapUsers).toContain(managerBId);
    expect(snapUsers).not.toContain(managerCId);

    // Lock notifications exist.
    const lockNotice = await db.query(`select count(*)::int as c from public.notifications where match_id = $1 and type = 'roster_locked' and user_id = $2`, [match1Id, managerAId]);
    expect(lockNotice.rows[0].c).toBe(1);

    // Locked team cannot be changed by the manager through RPC or direct table writes.
    const blocked = await saveTeam(managerA, match1Id, p.slice(0, 7), p[0], true);
    expect(blocked.error?.message ?? '').toContain('Kadro kilidi kapandı');
    const pickDelete = await managerA.from('fantasy_picks').delete().eq('fantasy_team_id', teamA1Id);
    expect(pickDelete.error !== null || (pickDelete.data ?? []).length === 0).toBe(true);
    const pickCount = await db.query(`select count(*)::int as c from public.fantasy_picks where fantasy_team_id = $1`, [teamA1Id]);
    expect(pickCount.rows[0].c).toBe(7);
    const snapInsert = await managerA.from('fantasy_team_snapshots').insert({ fantasy_team_id: teamA1Id, league_id: leagueId, season_id: seasonId, match_id: match1Id, user_id: managerAId, version: 99, picks: [], is_complete: false });
    expect(snapInsert.error).not.toBeNull();
  });

  it('yönetici kadro penceresini gerekçeyle yeniden açar; işlem loglanır ve yeni sürüm anlık görüntüsü oluşur', async () => {
    const p = players.map((player) => player.id);

    // Short reason is rejected.
    const beforeReopen = await db.query(`select match_date from public.matches where id = $1`, [match1Id]);
    const matchDate = new Date(beforeReopen.rows[0].match_date as string);
    const newDeadline = new Date(Math.min(matchDate.getTime() - 30 * 60000, Date.now() + 2 * 3600000));
    const shortReason = await admin.rpc('admin_reopen_roster', { p_match_id: match1Id, p_new_deadline: newDeadline.toISOString(), p_reason: 'kısa' });
    expect(shortReason.error).not.toBeNull();

    const reopened = await rpcOk<{ status: string }>(admin, 'admin_reopen_roster', {
      p_match_id: match1Id,
      p_new_deadline: newDeadline.toISOString(),
      p_reason: 'Test amaçlı istisnai kadro penceresi açma gerekçesi.',
    });
    expect(reopened.status).toBe('scheduled');

    const reopenLog = await db.query(
      `select action, details from public.audit_logs where league_id = $1 and action = 'roster.reopened_override' order by created_at desc limit 1`,
      [leagueId],
    );
    expect(reopenLog.rows).toHaveLength(1);
    expect(reopenLog.rows[0].details.reason).toContain('istisnai kadro penceresi');
    expect(reopenLog.rows[0].details.new_deadline).toBeTruthy();

    // Revealed view hides teams again while the window is open.
    const hiddenAgain = await managerB.from('v_revealed_fantasy_teams').select('*').eq('match_id', match1Id);
    expect(hiddenAgain.error).toBeNull();
    expect(hiddenAgain.data ?? []).toHaveLength(0);

    // Teams return to draft; managers resubmit. A changes the captain to p1.
    const resubmitA = await saveTeam(managerA, match1Id, p.slice(0, 7), p[1], true);
    expect(resubmitA.error).toBeNull();
    const resubmitB = await saveTeam(managerB, match1Id, p.slice(1, 8), p[2], true);
    expect(resubmitB.error).toBeNull();

    // Second lock creates version 2 snapshots.
    await setDeadlineInPast(match1Id);
    const relock = await rpcOk<{ locked_matches: number }>(admin, 'process_roster_deadlines');
    expect(relock.locked_matches).toBeGreaterThanOrEqual(1);

    const latestSnaps = await db.query(
      `select user_id, max(version) as version from public.fantasy_team_snapshots where match_id = $1 group by user_id`,
      [match1Id],
    );
    expect(latestSnaps.rows.every((row) => row.version === 2)).toBe(true);

    const revealed = await managerB.from('v_revealed_fantasy_teams').select('*').eq('match_id', match1Id);
    expect(revealed.error).toBeNull();
    const revealedRows = (revealed.data ?? []) as Array<{ user_id: string; version: number; captain_player_id: string }>;
    expect(revealedRows).toHaveLength(2);
    expect(revealedRows.every((row) => row.version === 2)).toBe(true);
    expect(revealedRows.find((row) => row.user_id === managerAId)?.captain_player_id).toBe(p[1]);

    // Rival manager still cannot call reopen.
    await rpcExpectError(managerA, 'admin_reopen_roster', { p_match_id: match1Id, p_new_deadline: newDeadline.toISOString(), p_reason: 'Yetkisiz deneme gerekçesi uzun.' });
  });

  it('istatistik doğrulama, onay, puanlama, kaptan çarpanı, sıralama, ödüller ve bildirimler', async () => {
    const p = players.map((player) => player.id);
    const validStats = [
      { player_id: p[0], team_side: 'A', played: true, goals: 2, assists: 0 },
      { player_id: p[1], team_side: 'A', played: true, goals: 1, assists: 1 },
      { player_id: p[2], team_side: 'A', played: true, goals: 0, assists: 1 },
      { player_id: p[3], team_side: 'A', played: false, goals: 0, assists: 0 },
      { player_id: p[4], team_side: 'A', played: true, goals: 0, assists: 0 },
      { player_id: p[5], team_side: 'B', played: true, goals: 0, assists: 1 },
      { player_id: p[6], team_side: 'B', played: true, goals: 0, assists: 0 },
      { player_id: p[7], team_side: 'B', played: true, goals: 1, assists: 0 },
    ];

    // Invalid statistics are rejected.
    const mismatch = await admin.rpc('admin_save_match_stats', { p_match_id: match1Id, p_team_a_score: 4, p_team_b_score: 1, p_stats: validStats, p_submit: false });
    expect(mismatch.error?.message ?? '').toContain('uyuşmuyor');
    const nonPlayedGoal = await admin.rpc('admin_save_match_stats', {
      p_match_id: match1Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_stats: validStats.map((row) => (row.player_id === p[3] ? { ...row, played: false, goals: 0, assists: 0 } : row)).concat([{ player_id: p[8], team_side: 'A', played: false, goals: 1, assists: 0 }]),
      p_submit: false,
    });
    expect(nonPlayedGoal.error?.message ?? '').toContain('Oynamayan');

    // Manager cannot enter stats or approve.
    await rpcExpectError(managerA, 'admin_save_match_stats', { p_match_id: match1Id, p_team_a_score: 3, p_team_b_score: 1, p_stats: validStats, p_submit: true });
    await rpcExpectError(managerA, 'admin_approve_match', { p_match_id: match1Id, p_note: null });

    // Save draft, then submit to approval.
    const saved = await rpcOk<{ status: string; stats_count: number }>(admin, 'admin_save_match_stats', { p_match_id: match1Id, p_team_a_score: 3, p_team_b_score: 1, p_stats: validStats, p_submit: false });
    expect(saved.status).toBe('stats_pending');
    expect(saved.stats_count).toBe(validStats.length);

    const calcBefore = await db.query(`select count(*)::int as c from public.fantasy_score_calculations where match_id = $1`, [match1Id]);
    expect(calcBefore.rows[0].c).toBe(0);

    const submitted = await rpcOk<{ status: string }>(admin, 'admin_save_match_stats', { p_match_id: match1Id, p_team_a_score: 3, p_team_b_score: 1, p_stats: validStats, p_submit: true });
    expect(submitted.status).toBe('pending_approval');

    // Approve → automatic calculation, rankings, awards and notifications.
    const approved = await rpcOk<{ calculation_id: string; version: number; team_totals: Record<string, number> }>(admin, 'admin_approve_match', { p_match_id: match1Id, p_note: 'Test onayı' });
    calculationV1Id = approved.calculation_id;
    expect(Number(approved.version)).toBe(1);
    expect(Number(approved.team_totals[managerAId])).toBe(35.5);
    expect(Number(approved.team_totals[managerBId])).toBe(27);
    expect(approved.team_totals[managerCId]).toBeUndefined();

    const matchStatus = await db.query(`select status, approved_at from public.matches where id = $1`, [match1Id]);
    expect(matchStatus.rows[0].status).toBe('completed');
    expect(matchStatus.rows[0].approved_at).not.toBeNull();

    // Detailed player scores for manager A.
    const scoresA = await managerA.from('fantasy_player_scores').select('*').eq('match_id', match1Id).eq('user_id', managerAId);
    expect(scoresA.error).toBeNull();
    const rowsA = (scoresA.data ?? []) as Array<Record<string, unknown>>;
    expect(rowsA).toHaveLength(7);
    const captainRow = rowsA.find((row) => row.is_captain === true);
    expect(captainRow?.player_id).toBe(p[1]);
    expect(Number(captainRow?.base_points)).toBe(9);
    expect(Number(captainRow?.captain_multiplier)).toBe(1.5);
    expect(Number(captainRow?.final_points)).toBe(13.5);
    const nonParticipant = rowsA.find((row) => row.player_id === p[3]);
    expect(nonParticipant?.participated).toBe(false);
    expect(Number(nonParticipant?.final_points)).toBe(0);
    const losingTeamScorer = rowsA.find((row) => row.player_id === p[5]);
    expect(Number(losingTeamScorer?.winning_bonus_points)).toBe(0);
    expect(Number(losingTeamScorer?.assist_points)).toBe(2);
    const totalA = rowsA.reduce((sum, row) => sum + Number(row.final_points), 0);
    expect(totalA).toBe(35.5);

    // Weekly leaderboard (includes all active members: admin and incomplete manager C both have 0).
    const weekly = await managerB.from('v_weekly_leaderboard').select('*').eq('match_id', match1Id);
    expect(weekly.error).toBeNull();
    const weeklyRows = (weekly.data ?? []) as Array<{ user_id: string; fantasy_points: number; rank: number; scored_players: number }>;
    expect(weeklyRows).toHaveLength(4);
    const wA = weeklyRows.find((row) => row.user_id === managerAId);
    const wB = weeklyRows.find((row) => row.user_id === managerBId);
    const wC = weeklyRows.find((row) => row.user_id === managerCId);
    const wAdmin = weeklyRows.find((row) => row.user_id === adminId);
    expect(Number(wA?.fantasy_points)).toBe(35.5);
    expect(wA?.rank).toBe(1);
    expect(Number(wB?.fantasy_points)).toBe(27);
    expect(wB?.rank).toBe(2);
    expect(Number(wC?.fantasy_points)).toBe(0);
    expect(wC?.scored_players).toBe(0);
    expect(wC?.rank).toBe(3);
    expect(Number(wAdmin?.fantasy_points)).toBe(0);
    expect(wAdmin?.rank).toBe(3);

    // Season leaderboard cumulative.
    const seasonRows = await db.query(`select user_id, total_points, rank, matches_scored from public.v_season_leaderboard where season_id = $1 order by rank`, [seasonId]);
    expect(Number(seasonRows.rows.find((row) => row.user_id === managerAId)?.total_points)).toBe(35.5);
    expect(seasonRows.rows.find((row) => row.user_id === managerAId)?.rank).toBe(1);

    // Awards.
    const awards = await admin.from('weekly_awards').select('*').eq('match_id', match1Id);
    expect(awards.error).toBeNull();
    const awardRows = (awards.data ?? []) as Array<{ award_type: string; user_id: string | null; player_id: string | null; value: number; details: Record<string, unknown> }>;
    const byType = (type: string) => awardRows.filter((award) => award.award_type === type);
    expect(byType('weekly_champion')).toHaveLength(1);
    expect(byType('weekly_champion')[0].value).toBe(3);
    expect(byType('weekly_champion')[0].details.team_name).toBe('Test Takım A');
    expect(byType('best_fantasy_manager')).toHaveLength(1);
    expect(Number(byType('best_fantasy_manager')[0].value)).toBe(35.5);
    expect(byType('best_fantasy_manager')[0].user_id).toBe(managerAId);
    expect(byType('top_scorer')).toHaveLength(1);
    expect(byType('top_scorer')[0].player_id).toBe(p[0]);
    expect(byType('best_captain')).toHaveLength(1);
    expect(byType('best_captain')[0].user_id).toBe(managerAId);
    expect(Number(byType('best_captain')[0].value)).toBe(13.5);
    const mostSelected = byType('most_selected');
    expect(mostSelected.length).toBeGreaterThanOrEqual(1);
    expect(mostSelected.every((award) => award.value === 2)).toBe(true);

    // Notifications: everyone gets results; A gets weekly_score with their total, C does not (0 points).
    const notifA = await db.query(`select id, type, body, data from public.notifications where match_id = $1 and user_id = $2`, [match1Id, managerAId]);
    const typesA = notifA.rows.map((row) => row.type as string);
    expect(typesA).toContain('results');
    const weeklyScoreNotice = notifA.rows.find((row) => row.type === 'weekly_score');
    expect(weeklyScoreNotice).toBeTruthy();
    expect(weeklyScoreNotice?.body).toContain('35,5 puan kazandın');
    const notifC = await db.query(`select type from public.notifications where match_id = $1 and user_id = $2`, [match1Id, managerCId]);
    expect(notifC.rows.map((row) => row.type as string)).toContain('results');
    expect(notifC.rows.map((row) => row.type as string)).not.toContain('weekly_score');

    // Notifications are private to each user and can be marked read.
    const rivalNotif = await managerB.from('notifications').select('*').eq('id', (weeklyScoreNotice as { id: string }).id);
    expect(rivalNotif.error).toBeNull();
    expect(rivalNotif.data ?? []).toHaveLength(0);
    const readResult = await rpcOk(managerA, 'mark_all_notifications_read');
    expect(Number(readResult)).toBeGreaterThan(0);
    const unreadA = await db.query(`select count(*)::int as c from public.notifications where user_id = $1 and is_read = false`, [managerAId]);
    expect(unreadA.rows[0].c).toBe(0);
  });

  it('yeniden hesaplama idempotenttir; kaynak veri değişirse yeni sürüm yayınlar ve eski sürümü korur', async () => {
    const p = players.map((player) => player.id);

    // Same source → same result, no new version, audit logged.
    const noChange = await rpcOk<{ idempotent: boolean; calculation_id: string; version: number }>(admin, 'admin_recalculate_match', { p_match_id: match1Id });
    expect(noChange.idempotent).toBe(true);
    expect(noChange.calculation_id).toBe(calculationV1Id);
    expect(noChange.version).toBe(1);
    const calcCountAfterIdempotent = await db.query(`select count(*)::int as c from public.fantasy_score_calculations where match_id = $1`, [match1Id]);
    expect(calcCountAfterIdempotent.rows[0].c).toBe(1);
    const noChangeLog = await db.query(`select count(*)::int as c from public.audit_logs where league_id = $1 and action = 'match.recalculated_no_change'`, [leagueId]);
    expect(noChangeLog.rows[0].c).toBe(1);
    const weeklyAfterIdempotent = await db.query(`select fantasy_points from public.v_weekly_leaderboard where match_id = $1 and user_id = $2`, [match1Id, managerBId]);
    expect(Number(weeklyAfterIdempotent.rows[0].fantasy_points)).toBe(27);
    expect(p.length).toBe(26);

    // Simulate a data correction at the database level (2-2 becomes 3-2: p7 scored a second goal).
    // Production official stats cannot be edited by clients; this validates engine recalculation.
    await db.query(`update public.player_match_stats set goals = 2 where match_id = $1 and player_id = $2`, [match1Id, p[7]]);
    await db.query(`update public.match_teams set score = 2 where match_id = $1 and side = 'B'`, [match1Id]);

    const recalculated = await rpcOk<{ idempotent: boolean; calculation_id: string; version: number; team_totals: Record<string, number> }>(admin, 'admin_recalculate_match', { p_match_id: match1Id });
    expect(recalculated.idempotent).toBe(false);
    calculationV2Id = recalculated.calculation_id;
    expect(recalculated.version).toBe(2);
    expect(recalculated.calculation_id).not.toBe(calculationV1Id);
    expect(Number(recalculated.team_totals[managerAId])).toBe(35.5);
    expect(Number(recalculated.team_totals[managerBId])).toBe(30);

    // Old version kept as superseded; exactly one published version.
    const calcs = await db.query(`select id, version, status from public.fantasy_score_calculations where match_id = $1 order by version`, [match1Id]);
    expect(calcs.rows).toHaveLength(2);
    expect(calcs.rows[0]).toMatchObject({ id: calculationV1Id, version: 1, status: 'superseded' });
    expect(calcs.rows[1]).toMatchObject({ id: calculationV2Id, version: 2, status: 'published' });

    // Leaderboard and awards reflect the latest published calculation.
    const weekly = await db.query(`select fantasy_points, rank from public.v_weekly_leaderboard where match_id = $1 and user_id = $2`, [match1Id, managerBId]);
    expect(Number(weekly.rows[0].fantasy_points)).toBe(30);
    const topScorers = await db.query(`select player_id from public.weekly_awards where match_id = $1 and award_type = 'top_scorer' order by player_id`, [match1Id]);
    expect(topScorers.rows.map((row) => row.player_id).sort()).toEqual([p[0], p[7]].sort());

    const recalcNotice = await db.query(`select count(*)::int as c from public.notifications where match_id = $1 and type = 'score_recalculated' and user_id = $2`, [match1Id, managerAId]);
    expect(recalcNotice.rows[0].c).toBe(1);
  });

  it('beraberlikte galibiyet bonusu yoktur, eşit puanlar sıralamayı paylaşır, sezon toplamı kümülatiftir', async () => {
    const p = players.map((player) => player.id);

    // Match 2 squads (all complete).
    const saveA = await saveTeam(managerA, match2Id, p.slice(0, 7), p[1], true);
    expect(saveA.error).toBeNull();
    const saveB = await saveTeam(managerB, match2Id, p.slice(1, 8), p[5], true);
    expect(saveB.error).toBeNull();
    const saveC = await saveTeam(managerC, match2Id, [p[0], p[2], p[3], p[4], p[5], p[6], p[7]], p[2], true);
    expect(saveC.error).toBeNull();

    await setDeadlineInPast(match2Id);
    const processed = await rpcOk<{ locked_matches: number }>(managerA, 'process_roster_deadlines');
    expect(processed.locked_matches).toBeGreaterThanOrEqual(1);

    const match2Status = await db.query(`select status from public.matches where id = $1`, [match2Id]);
    expect(match2Status.rows[0].status).toBe('rosters_locked');

    // 1-1 draw.
    const drawStats = [
      { player_id: p[0], team_side: 'A', played: true, goals: 1, assists: 0 },
      { player_id: p[1], team_side: 'A', played: true, goals: 0, assists: 1 },
      { player_id: p[2], team_side: 'A', played: true, goals: 0, assists: 0 },
      { player_id: p[3], team_side: 'A', played: true, goals: 0, assists: 0 },
      { player_id: p[5], team_side: 'B', played: true, goals: 0, assists: 1 },
      { player_id: p[6], team_side: 'B', played: true, goals: 0, assists: 0 },
      { player_id: p[7], team_side: 'B', played: true, goals: 1, assists: 0 },
    ];
    const saved = await rpcOk(admin, 'admin_save_match_stats', { p_match_id: match2Id, p_team_a_score: 1, p_team_b_score: 1, p_stats: drawStats, p_submit: true });
    expect(saved.status).toBe('pending_approval');

    const approved = await rpcOk<{ calculation_id: string; team_totals: Record<string, number> }>(admin, 'admin_approve_match', { p_match_id: match2Id, p_note: null });
    expect(Number(approved.team_totals[managerAId])).toBe(8);
    expect(Number(approved.team_totals[managerBId])).toBe(8);
    expect(Number(approved.team_totals[managerCId])).toBe(8);

    // Draw: no win bonus, so players who played get 0 bonus; all three managers share rank 1 with 8 points.
    const scores = await admin.from('fantasy_player_scores').select('*').eq('match_id', match2Id);
    expect(scores.error).toBeNull();
    expect((scores.data ?? []).every((row) => Number(row.winning_bonus_points) === 0)).toBe(true);
    expect((scores.data ?? []).every((row) => row.winning_team === false)).toBe(true);

    const weekly = await admin.from('v_weekly_leaderboard').select('*').eq('match_id', match2Id);
    expect(weekly.error).toBeNull();
    const weeklyRows = (weekly.data ?? []) as Array<{ user_id: string; fantasy_points: number; rank: number }>;
    expect(weeklyRows).toHaveLength(4);
    expect(weeklyRows.filter((row) => row.user_id !== adminId)).toHaveLength(3);
    expect(weeklyRows.filter((row) => row.user_id !== adminId).every((row) => Number(row.fantasy_points) === 8)).toBe(true);
    expect(weeklyRows.filter((row) => row.user_id !== adminId).every((row) => row.rank === 1)).toBe(true);
    const wAdmin2 = weeklyRows.find((row) => row.user_id === adminId);
    expect(Number(wAdmin2?.fantasy_points)).toBe(0);
    expect(wAdmin2?.rank).toBe(4);

    // Draw awards: no weekly champion; three joint best managers.
    const awards = await admin.from('weekly_awards').select('*').eq('match_id', match2Id);
    expect(awards.error).toBeNull();
    const awardRows = (awards.data ?? []) as Array<{ award_type: string; value: number }>;
    expect(awardRows.filter((award) => award.award_type === 'weekly_champion')).toHaveLength(0);
    expect(awardRows.filter((award) => award.award_type === 'best_fantasy_manager')).toHaveLength(3);
    expect(awardRows.filter((award) => award.award_type === 'most_selected').length).toBeGreaterThanOrEqual(1);

    // Cumulative season ranking: A 35.5 + 8 = 43.5, B 30 + 8 = 38, C 0 + 8 = 8, admin (no team) 0.
    const seasonRows = await admin.from('v_season_leaderboard').select('*').eq('season_id', seasonId);
    expect(seasonRows.error).toBeNull();
    const season = (seasonRows.data ?? []) as Array<{ user_id: string; total_points: number; matches_scored: number; rank: number }>;
    expect(season).toHaveLength(4);
    const sA = season.find((row) => row.user_id === managerAId);
    const sB = season.find((row) => row.user_id === managerBId);
    const sC = season.find((row) => row.user_id === managerCId);
    const sAdmin = season.find((row) => row.user_id === adminId);
    expect(Number(sA?.total_points)).toBe(43.5);
    expect(sA?.matches_scored).toBe(2);
    expect(sA?.rank).toBe(1);
    expect(Number(sB?.total_points)).toBe(38);
    expect(sB?.matches_scored).toBe(2);
    expect(sB?.rank).toBe(2);
    expect(Number(sC?.total_points)).toBe(8);
    expect(sC?.matches_scored).toBe(1);
    expect(sC?.rank).toBe(3);
    expect(Number(sAdmin?.total_points)).toBe(0);
    expect(sAdmin?.matches_scored).toBe(0);
    expect(sAdmin?.rank).toBe(4);

    // Player analytics views come from real records.
    const playerStats = await managerB.from('v_player_season_stats').select('*').eq('season_id', seasonId).eq('player_id', p[0]).maybeSingle();
    expect(playerStats.error).toBeNull();
    expect(playerStats.data?.goals).toBe(3);
    expect(playerStats.data?.matches_played).toBe(2);
    expect(Number(playerStats.data?.fantasy_points)).toBe(13);

    const selectionStats = await managerB.from('v_player_selection_stats').select('*').eq('season_id', seasonId).eq('player_id', p[5]).maybeSingle();
    expect(selectionStats.error).toBeNull();
    // Match 1: A + B (2), Match 2: A + B + C (3) = 5 selections; p5 was captain once (manager B in match 2).
    expect(selectionStats.data?.selections).toBe(5);
    expect(selectionStats.data?.captain_selections).toBe(1);

    // History: all matches and published calculations remain accessible for audit.
    const auditActions = await db.query(`select distinct action from public.audit_logs where league_id = $1`, [leagueId]);
    const actions = auditActions.rows.map((row) => row.action as string);
    for (const required of ['match.created', 'match.stats_saved', 'match.stats_submitted', 'match.approved', 'roster.locked', 'roster.reopened_override', 'match.recalculated']) {
      expect(actions).toContain(required);
    }
  });

  it('resmi haftalık kadrolar: yönetici skor ve A/B kadrosu girer, üyeler onay öncesi görür, gol/asist korunur', async () => {
    const p = players.map((player) => player.id);
    const [, , friday3] = futureFridays(3);
    const created = await rpcOk<{ id: string }>(admin, 'admin_create_match', {
      p_season_id: seasonId,
      p_week_number: 3,
      p_match_date: friday3.toISOString(),
      p_team_a_name: 'Resmi Kadro A',
      p_team_b_name: 'Resmi Kadro B',
      p_notes: 'Resmi kadro DB test hafta 3',
    });
    const match3Id = created.id;

    type WeekRow = {
      match_id: string;
      week_number: number;
      status: string;
      team_a: { name: string; score: number | null };
      team_b: { name: string; score: number | null };
      lineup_a: Array<{ player_id: string; full_name: string; jersey_number: number | null; position: string }>;
      lineup_b: Array<{ player_id: string; full_name: string; jersey_number: number | null; position: string }>;
    };
    type WeeksResult = { weeks: WeekRow[] };

    // Anonymous access is rejected; a member can read the archive before the lock but lineups are empty.
    await rpcExpectError(anon, 'get_official_week_squads');
    const before = await rpcOk<WeeksResult>(managerA, 'get_official_week_squads');
    const weekBefore = before.weeks.find((week) => week.match_id === match3Id);
    expect(weekBefore).toBeTruthy();
    expect(weekBefore?.lineup_a).toHaveLength(0);
    expect(weekBefore?.lineup_b).toHaveLength(0);
    expect(weekBefore?.team_a.score).toBeNull();

    const lineupA = p.slice(0, 7).map((id) => ({ player_id: id, team_side: 'A' }));
    const lineupB = p.slice(7, 14).map((id) => ({ player_id: id, team_side: 'B' }));

    // Scheduled matches cannot receive an official lineup; non-admins cannot save one.
    const scheduledSave = await rpcExpectError(admin, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_players: [...lineupA, ...lineupB],
    });
    expect(scheduledSave.message).toContain('kadro kilidi');

    await setDeadlineInPast(match3Id);
    await rpcOk(admin, 'process_roster_deadlines');
    const lockedStatus = await db.query(`select status from public.matches where id = $1`, [match3Id]);
    expect(lockedStatus.rows[0].status).toBe('rosters_locked');

    const managerSave = await rpcExpectError(managerA, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_players: [...lineupA, ...lineupB],
    });
    expect(managerSave.message).toContain('yönetici');

    // Validation: each team needs at least one player and a player can appear only once.
    const missingB = await rpcExpectError(admin, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_players: lineupA,
    });
    expect(missingB.message).toContain('Her iki takım');
    const duplicate = await rpcExpectError(admin, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_players: [{ player_id: p[0], team_side: 'A' }, { player_id: p[0], team_side: 'B' }],
    });
    expect(duplicate.message).toContain('yalnızca bir kez');

    // Valid official lineup and score.
    const saved = await rpcOk<{ status: string; team_a_count: number; team_b_count: number; score_a: number; score_b: number }>(admin, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_players: [...lineupA, ...lineupB],
    });
    expect(saved.status).toBe('stats_pending');
    expect(saved.team_a_count).toBe(7);
    expect(saved.team_b_count).toBe(7);
    expect(saved.score_a).toBe(3);
    expect(saved.score_b).toBe(1);

    const matchRow = await db.query(`select status from public.matches where id = $1`, [match3Id]);
    expect(matchRow.rows[0].status).toBe('stats_pending');
    const teamRows = await db.query(`select side, score from public.match_teams where match_id = $1 order by side`, [match3Id]);
    expect(teamRows.rows).toEqual([{ side: 'A', score: 3 }, { side: 'B', score: 1 }]);
    const statCount = await db.query(`select count(*)::int as c from public.player_match_stats where match_id = $1 and participated`, [match3Id]);
    expect(statCount.rows[0].c).toBe(14);

    // Members see the official squads and score before approval, without goals/assists.
    const after = await rpcOk<WeeksResult>(managerA, 'get_official_week_squads');
    const week = after.weeks.find((item) => item.match_id === match3Id);
    expect(week).toBeTruthy();
    expect(week?.team_a).toEqual({ name: 'Resmi Kadro A', score: 3 });
    expect(week?.team_b).toEqual({ name: 'Resmi Kadro B', score: 1 });
    expect(week?.lineup_a).toHaveLength(7);
    expect(week?.lineup_b).toHaveLength(7);
    expect(new Set(week?.lineup_a.map((player) => player.player_id))).toEqual(new Set(p.slice(0, 7)));
    expect(new Set(week?.lineup_b.map((player) => player.player_id))).toEqual(new Set(p.slice(7, 14)));
    expect(week?.lineup_a[0]).not.toHaveProperty('goals');
    expect(week?.lineup_a[0]).not.toHaveProperty('assists');
    expect(week?.lineup_a[0].full_name).toBe(players[0].full_name);
    expect(after.weeks.some((item) => item.match_id === match2Id && item.status === 'completed' && item.lineup_a.length > 0)).toBe(true);

    // Raw official stats stay hidden from members until approval; the archive RPC is the only pre-approval view.
    const hiddenStats = await managerA.from('player_match_stats').select('id').eq('match_id', match3Id);
    expect(hiddenStats.error).toBeNull();
    expect(hiddenStats.data ?? []).toHaveLength(0);

    // Completed matches are immutable.
    const completedSave = await rpcExpectError(admin, 'admin_save_official_lineup', {
      p_match_id: match1Id,
      p_team_a_score: 1,
      p_team_b_score: 0,
      p_players: lineupA,
    });
    expect(completedSave.message).toContain('Tamamlanan');

    // Goals/assists entered in the stats screen are preserved when the same lineup is saved again.
    const statsPayload: Array<{ player_id: string; team_side: string; played: boolean; goals: number; assists: number }> = [
      { player_id: p[0], team_side: 'A', played: true, goals: 2, assists: 0 },
      { player_id: p[1], team_side: 'A', played: true, goals: 1, assists: 2 },
      ...p.slice(2, 7).map((id) => ({ player_id: id, team_side: 'A', played: true, goals: 0, assists: 0 })),
      { player_id: p[7], team_side: 'B', played: true, goals: 1, assists: 0 },
      { player_id: p[8], team_side: 'B', played: true, goals: 0, assists: 1 },
      ...p.slice(9, 14).map((id) => ({ player_id: id, team_side: 'B', played: true, goals: 0, assists: 0 })),
    ];
    const statsSaved = await rpcOk<{ status: string }>(admin, 'admin_save_match_stats', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_stats: statsPayload,
      p_submit: true,
    });
    expect(statsSaved.status).toBe('pending_approval');

    const resaved = await rpcOk<{ status: string; goals_a: number; goals_b: number; goals_match: boolean }>(admin, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 3,
      p_team_b_score: 1,
      p_players: [...lineupA, ...lineupB],
    });
    expect(resaved.status).toBe('stats_pending');
    expect(resaved.goals_a).toBe(3);
    expect(resaved.goals_b).toBe(1);
    expect(resaved.goals_match).toBe(true);
    const preserved = await db.query(
      `select player_id, team_side, goals, assists from public.player_match_stats where match_id = $1 and player_id = any($2::uuid[])`,
      [match3Id, [p[0], p[1], p[7], p[8]]],
    );
    const byPlayer = new Map(preserved.rows.map((row) => [row.player_id as string, row]));
    expect(byPlayer.get(p[0])).toMatchObject({ team_side: 'A', goals: 2, assists: 0 });
    expect(byPlayer.get(p[1])).toMatchObject({ team_side: 'A', goals: 1, assists: 2 });
    expect(byPlayer.get(p[7])).toMatchObject({ team_side: 'B', goals: 1, assists: 0 });
    expect(byPlayer.get(p[8])).toMatchObject({ team_side: 'B', goals: 0, assists: 1 });

    // Moving a player to the other team resets their goals/assists; dropped players leave the official stats.
    const movedLineup = [
      { player_id: p[0], team_side: 'B' },
      ...p.slice(1, 6).map((id) => ({ player_id: id, team_side: 'A' })),
      ...p.slice(7, 13).map((id) => ({ player_id: id, team_side: 'B' })),
    ];
    const moved = await rpcOk<{ team_a_count: number; team_b_count: number; goals_a: number; goals_b: number }>(admin, 'admin_save_official_lineup', {
      p_match_id: match3Id,
      p_team_a_score: 1,
      p_team_b_score: 1,
      p_players: movedLineup,
    });
    expect(moved.team_a_count).toBe(5);
    expect(moved.team_b_count).toBe(7);
    // p1 had 1 goal and 2 assists; a 1-goal team score can no longer hold those, so they reset.
    expect(moved.goals_a).toBe(0);
    expect(moved.goals_b).toBe(1);
    const movedRows = await db.query(
      `select player_id, team_side, goals, assists from public.player_match_stats where match_id = $1`,
      [match3Id],
    );
    const movedMap = new Map(movedRows.rows.map((row) => [row.player_id as string, row]));
    expect(movedMap.get(p[0])).toMatchObject({ team_side: 'B', goals: 0, assists: 0 });
    expect(movedMap.get(p[1])).toMatchObject({ team_side: 'A', goals: 0, assists: 0 });
    expect(movedMap.get(p[7])).toMatchObject({ team_side: 'B', goals: 1, assists: 0 });
    expect(movedMap.get(p[6])).toBeUndefined();
    expect(movedMap.get(p[13])).toBeUndefined();
    expect(movedRows.rows).toHaveLength(12);
    const participants = await db.query(`select count(*)::int as c from public.match_participants where match_id = $1`, [match3Id]);
    expect(participants.rows[0].c).toBe(12);

    const auditRow = await db.query(`select count(*)::int as c from public.audit_logs where league_id = $1 and action = 'match.official_lineup_saved' and entity_id = $2`, [leagueId, match3Id]);
    expect(auditRow.rows[0].c).toBeGreaterThanOrEqual(3);
  });

  it('canlı maç takibi: gol skoru artırır, asist ayrı sayılır, geri alma ve skor kaydı çalışır', async () => {
    const p = players.map((player) => player.id);
    const [, , , friday4] = futureFridays(4);
    const created = await rpcOk<{ id: string }>(admin, 'admin_create_match', {
      p_season_id: seasonId,
      p_week_number: 4,
      p_match_date: friday4.toISOString(),
      p_team_a_name: 'Canlı Takip A',
      p_team_b_name: 'Canlı Takip B',
      p_notes: 'Canlı takip DB test hafta 4',
    });
    const match4Id = created.id;
    await setDeadlineInPast(match4Id);
    await rpcOk(admin, 'process_roster_deadlines');

    const lineupA = p.slice(0, 7).map((id) => ({ player_id: id, team_side: 'A' }));
    const lineupB = p.slice(7, 14).map((id) => ({ player_id: id, team_side: 'B' }));
    await rpcOk(admin, 'admin_save_official_lineup', {
      p_match_id: match4Id,
      p_team_a_score: 0,
      p_team_b_score: 0,
      p_players: [...lineupA, ...lineupB],
    });

    type LiveResult = { goals: number; assists: number; applied: number; score_a: number; score_b: number; team_side: string };

    // Only admins can track live events; the player must be in the official lineup.
    const managerEvent = await rpcExpectError(managerA, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[0], p_field: 'goals', p_delta: 1 });
    expect(managerEvent.message).toContain('yönetici');
    const badField = await rpcExpectError(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[0], p_field: 'shots', p_delta: 1 });
    expect(badField.message).toContain('gol veya asist');
    const badDelta = await rpcExpectError(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[0], p_field: 'goals', p_delta: 2 });
    expect(badDelta.message).toContain('birer birer');
    const notInLineup = await rpcExpectError(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[15], p_field: 'goals', p_delta: 1 });
    expect(notInLineup.message).toContain('resmi kadrosunda değil');

    // A goal increments the player's goals and the team's score together.
    const goal1 = await rpcOk<LiveResult>(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[0], p_field: 'goals', p_delta: 1 });
    expect(goal1).toMatchObject({ goals: 1, assists: 0, applied: 1, score_a: 1, score_b: 0, team_side: 'A' });
    const assist1 = await rpcOk<LiveResult>(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[1], p_field: 'assists', p_delta: 1 });
    expect(assist1).toMatchObject({ goals: 0, assists: 1, applied: 1, score_a: 1, score_b: 0, team_side: 'A' });
    const goalB = await rpcOk<LiveResult>(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[7], p_field: 'goals', p_delta: 1 });
    expect(goalB).toMatchObject({ goals: 1, score_a: 1, score_b: 1, team_side: 'B' });

    const rows = await db.query(
      `select player_id, goals, assists from public.player_match_stats where match_id = $1 and player_id = any($2::uuid[])`,
      [match4Id, [p[0], p[1], p[7]]],
    );
    const statMap = new Map(rows.rows.map((row) => [row.player_id as string, row]));
    expect(statMap.get(p[0])).toMatchObject({ goals: 1, assists: 0 });
    expect(statMap.get(p[1])).toMatchObject({ goals: 0, assists: 1 });
    expect(statMap.get(p[7])).toMatchObject({ goals: 1, assists: 0 });
    const scores = await db.query(`select side, score from public.match_teams where match_id = $1 order by side`, [match4Id]);
    expect(scores.rows).toEqual([{ side: 'A', score: 1 }, { side: 'B', score: 1 }]);

    // Undo works; going below zero clamps to zero without changing the score.
    const undoGoal = await rpcOk<LiveResult>(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[0], p_field: 'goals', p_delta: -1 });
    expect(undoGoal).toMatchObject({ goals: 0, applied: -1, score_a: 0, score_b: 1 });
    const clampGoal = await rpcOk<LiveResult>(admin, 'admin_live_match_event', { p_match_id: match4Id, p_player_id: p[0], p_field: 'goals', p_delta: -1 });
    expect(clampGoal).toMatchObject({ goals: 0, applied: 0, score_a: 0, score_b: 1 });

    // Direct score entry is validated and admin-only.
    const managerScore = await rpcExpectError(managerA, 'admin_set_live_score', { p_match_id: match4Id, p_team_a_score: 2, p_team_b_score: 1 });
    expect(managerScore.message).toContain('yönetici');
    const badScore = await rpcExpectError(admin, 'admin_set_live_score', { p_match_id: match4Id, p_team_a_score: 120, p_team_b_score: 1 });
    expect(badScore.message).toContain('0 ile 99');
    const scoreSaved = await rpcOk<{ score_a: number; score_b: number; goals_a: number; goals_b: number; goals_match: boolean }>(admin, 'admin_set_live_score', {
      p_match_id: match4Id,
      p_team_a_score: 2,
      p_team_b_score: 1,
    });
    expect(scoreSaved).toMatchObject({ score_a: 2, score_b: 1, goals_a: 0, goals_b: 1, goals_match: false });
    const scoreRows = await db.query(`select side, score from public.match_teams where match_id = $1 order by side`, [match4Id]);
    expect(scoreRows.rows).toEqual([{ side: 'A', score: 2 }, { side: 'B', score: 1 }]);

    // Completed matches cannot be tracked live.
    const completedEvent = await rpcExpectError(admin, 'admin_live_match_event', { p_match_id: match1Id, p_player_id: p[0], p_field: 'goals', p_delta: 1 });
    expect(completedEvent.message).toContain('kadro kilidi');
    const completedScore = await rpcExpectError(admin, 'admin_set_live_score', { p_match_id: match1Id, p_team_a_score: 1, p_team_b_score: 1 });
    expect(completedScore.message).toContain('kadro kilidi');

    const auditEvents = await db.query(`select count(*)::int as c from public.audit_logs where league_id = $1 and action = 'match.live_event' and entity_id = $2`, [leagueId, match4Id]);
    expect(auditEvents.rows[0].c).toBe(4);
    const auditScore = await db.query(`select count(*)::int as c from public.audit_logs where league_id = $1 and action = 'match.live_score' and entity_id = $2`, [leagueId, match4Id]);
    expect(auditScore.rows[0].c).toBe(1);
  });

  it('hesap silme: bağlı hesap giriş kodu ve onay metniyle kendini silebilir; hatalı onay/kod reddedilir', async () => {
    const email = `baklava-db-invited-${suffix}@example.com`;
    const invitedId = await createTestUser(email, 'Test Davetli');
    const invited = await signIn(email);
    const playerOfInvited = players[4].id;
    await db.query(`update public.profiles set league_id = $1, player_id = $2, role = 'manager' where id = $3`, [leagueId, playerOfInvited, invitedId]);
    await db.query(`insert into public.league_members (league_id, user_id, role, is_active) values ($1, $2, 'manager', true)`, [leagueId, invitedId]);
    const codeRow = await db.query(`select code from public.login_codes where player_id = $1`, [playerOfInvited]);
    const loginCode = codeRow.rows[0].code as string;
    expect(loginCode).toMatch(/^[A-Z0-9]{10}$/);

    const wrongPhrase = await invited.rpc('delete_my_account', { p_code: loginCode, p_confirmation: 'SIL' });
    expect(wrongPhrase.error).not.toBeNull();
    expect(wrongPhrase.error?.message).toContain('HESABIMI SIL');

    const wrongCode = await invited.rpc('delete_my_account', { p_code: 'YANLISKOD1', p_confirmation: 'HESABIMI SIL' });
    expect(wrongCode.error).not.toBeNull();
    expect(wrongCode.error?.message).toContain('doğrulanamadı');

    // Lowercase confirmation, lowercase code and spaces are normalized by both RPCs.
    const spacedCode = `${loginCode.slice(0, 5).toLowerCase()} ${loginCode.slice(5).toLowerCase()}`;
    const preflight = await rpcOk<{ ok: boolean }>(invited, 'verify_account_deletion', { p_code: spacedCode, p_confirmation: 'hesabımı sil' });
    expect(preflight.ok).toBe(true);
    const deleted = await rpcOk<{ deleted: boolean; deleted_login_codes: number }>(invited, 'delete_my_account', { p_code: spacedCode, p_confirmation: 'hesabımı sil' });
    expect(deleted.deleted).toBe(true);
    expect(deleted.deleted_login_codes).toBe(1);
    const authLeft = await db.query(`select count(*)::int as c from auth.users where id = $1`, [invitedId]);
    expect(authLeft.rows[0].c).toBe(0);
    const profileLeft = await db.query(`select count(*)::int as c from public.profiles where id = $1`, [invitedId]);
    expect(profileLeft.rows[0].c).toBe(0);
    const codeLeft = await db.query(`select count(*)::int as c from public.login_codes where player_id = $1`, [playerOfInvited]);
    expect(codeLeft.rows[0].c).toBe(0);
  });

  it('hesap silme: kodsuz profil silinemez', async () => {
    const email = `baklava-db-nocode-${suffix}@example.com`;
    const noCodeId = await createTestUser(email, 'Test Kodsuz');
    const noCode = await signIn(email);

    const missingCode = await noCode.rpc('delete_my_account', { p_code: 'ABC1234567', p_confirmation: 'HESABIMI SIL' });
    expect(missingCode.error).not.toBeNull();
    expect(missingCode.error?.message).toContain('giriş kodu bulunamadı');
    const stillThere = await db.query(`select count(*)::int as c from public.profiles where id = $1`, [noCodeId]);
    expect(stillThere.rows[0].c).toBe(1);
  });

  it('hesap silme: tek yönetici, başka aktif üyeler varken hesabını silemez', async () => {
    const adminCodeRow = await db.query(`select code from public.login_codes where player_id = $1`, [players[0].id]);
    const error = await rpcExpectError(admin, 'delete_my_account', { p_code: adminCodeRow.rows[0].code, p_confirmation: 'HESABIMI SIL' });
    expect(error.message).toContain('yönetici');
    const adminStillThere = await db.query(`select count(*)::int as c from public.profiles where id = $1`, [adminId]);
    expect(adminStillThere.rows[0].c).toBe(1);
  });

  it('hesap silme: menajer hesabı tüm kişisel verileri ve geçmiş kayıtlardaki adını kalıcı olarak siler', async () => {
    const playerOfC = players[3].id;
    const codeRowC = await db.query(`select code from public.login_codes where player_id = $1`, [playerOfC]);
    const loginCodeC = codeRowC.rows[0].code as string;
    const token = `ExponentPushToken[deletion-test-${suffix}]`;
    await rpcOk(managerC, 'register_push_token', { p_expo_push_token: token, p_platform: 'ios', p_device_name: 'Silme testi cihazı' });
    const avatarPath = `${managerCId}/avatar-test.jpg`;
    await db.query(`insert into storage.objects (id, bucket_id, name) values (gen_random_uuid(), 'avatars', $1)`, [avatarPath]);

    // Rename the manager before deletion: audit history still holds the old name.
    // Deletion must remove both old and new names from audit text.
    await rpcOk(managerC, 'update_my_profile', { p_full_name: 'Test Menajer C Yeni', p_avatar_url: null });

    const before = await db.query(
      `select
         (select count(*)::int from public.fantasy_teams where user_id = $1) as teams,
         (select count(*)::int from public.fantasy_team_snapshots where user_id = $1) as snapshots,
         (select count(*)::int from public.fantasy_player_scores where user_id = $1) as scores,
         (select count(*)::int from public.notifications where user_id = $1) as notifications,
         (select count(*)::int from public.push_tokens where user_id = $1) as tokens,
         (select count(*)::int from public.fantasy_score_calculations where league_id = $2 and breakdown::text like '%' || $1::text || '%') as calculations`,
      [managerCId, leagueId],
    );
    expect(before.rows[0].teams).toBeGreaterThan(0);
    expect(before.rows[0].snapshots).toBeGreaterThan(0);
    expect(before.rows[0].scores).toBeGreaterThan(0);
    expect(before.rows[0].notifications).toBeGreaterThan(0);
    expect(before.rows[0].tokens).toBe(1);
    expect(before.rows[0].calculations).toBeGreaterThan(0);
    const teamIds = (await db.query(`select id from public.fantasy_teams where user_id = $1`, [managerCId])).rows.map((row) => row.id as string);

    // Preflight rejects wrong credentials without deleting the avatar or the account.
    const wrongVerifyCode = await managerC.rpc('verify_account_deletion', { p_code: 'YANLISKOD1', p_confirmation: 'HESABIMI SIL' });
    expect(wrongVerifyCode.error).not.toBeNull();
    expect(wrongVerifyCode.error?.message).toContain('doğrulanamadı');
    const wrongVerifyPhrase = await managerC.rpc('verify_account_deletion', { p_code: loginCodeC, p_confirmation: 'EMIN DEGILIM' });
    expect(wrongVerifyPhrase.error).not.toBeNull();
    expect(wrongVerifyPhrase.error?.message).toContain('HESABIMI SIL');
    const unchanged = await db.query(
      `select
         (select count(*)::int from public.profiles where id = $1) as profiles,
         (select count(*)::int from public.fantasy_teams where user_id = $1) as teams,
         (select count(*)::int from storage.objects where bucket_id = 'avatars' and split_part(name, '/', 1) = $1::text) as avatars`,
      [managerCId],
    );
    expect(unchanged.rows[0].profiles).toBe(1);
    expect(unchanged.rows[0].teams).toBe(before.rows[0].teams);
    expect(unchanged.rows[0].avatars).toBe(1);

    const verifyOk = await rpcOk<{ ok: boolean }>(managerC, 'verify_account_deletion', { p_code: loginCodeC, p_confirmation: 'HESABIMI SIL' });
    expect(verifyOk.ok).toBe(true);
    const stillThere = await db.query(`select count(*)::int as c from public.profiles where id = $1`, [managerCId]);
    expect(stillThere.rows[0].c).toBe(1);

    const wrongCode = await managerC.rpc('delete_my_account', { p_code: 'YANLISKOD1', p_confirmation: 'HESABIMI SIL' });
    expect(wrongCode.error).not.toBeNull();
    expect(wrongCode.error?.message).toContain('doğrulanamadı');
    const wrongPhrase = await managerC.rpc('delete_my_account', { p_code: loginCodeC, p_confirmation: 'EMIN DEGILIM' });
    expect(wrongPhrase.error).not.toBeNull();
    expect(wrongPhrase.error?.message).toContain('HESABIMI SIL');

    const result = await rpcOk<{ deleted: boolean; fantasy_teams: number; snapshots: number; player_scores: number; notifications: number; push_tokens: number; avatar_objects: number; scrubbed_calculations: number; deleted_awards: number; removed_audit_entries: number; deleted_login_codes: number }>(
      managerC,
      'delete_my_account',
      { p_code: loginCodeC, p_confirmation: 'HESABIMI SIL' },
    );
    expect(result.deleted).toBe(true);
    expect(result.fantasy_teams).toBe(before.rows[0].teams);
    expect(result.snapshots).toBe(before.rows[0].snapshots);
    expect(result.player_scores).toBe(before.rows[0].scores);
    expect(result.notifications).toBe(before.rows[0].notifications);
    expect(result.push_tokens).toBe(1);
    expect(result.avatar_objects).toBe(1);
    expect(result.scrubbed_calculations).toBe(before.rows[0].calculations);
    expect(result.deleted_awards).toBeGreaterThan(0);
    expect(result.removed_audit_entries).toBeGreaterThan(0);
    expect(result.deleted_login_codes).toBe(1);

    // Auth account, profile, membership and all user-owned rows are gone.
    const leftovers = await db.query(
      `select
         (select count(*)::int from auth.users where id = $1) as auth_users,
         (select count(*)::int from public.profiles where id = $1) as profiles,
         (select count(*)::int from public.league_members where user_id = $1) as members,
         (select count(*)::int from public.fantasy_teams where user_id = $1) as teams,
         (select count(*)::int from public.fantasy_team_snapshots where user_id = $1) as snapshots,
         (select count(*)::int from public.fantasy_player_scores where user_id = $1) as scores,
         (select count(*)::int from public.notifications where user_id = $1) as notifications,
         (select count(*)::int from public.push_tokens where user_id = $1) as tokens,
         (select count(*)::int from public.weekly_awards where user_id = $1) as awards,
         (select count(*)::int from public.fantasy_picks where fantasy_team_id = any($2::uuid[])) as picks,
         (select count(*)::int from storage.objects where bucket_id = 'avatars' and split_part(name, '/', 1) = $1::text) as avatars,
         (select count(*)::int from public.login_codes where player_id = $3) as login_codes,
         (select count(*)::int from public.profiles where player_id = $3) as linked_player`,
      [managerCId, teamIds, playerOfC],
    );
    for (const [key, value] of Object.entries(leftovers.rows[0] as Record<string, number>)) {
      expect(value, `${key} sıfır olmalıydı`).toBe(0);
    }

    // Stored scoring history no longer contains the deleted manager's id, name or team.
    const calculations = await db.query(`select team_totals, breakdown from public.fantasy_score_calculations where league_id = $1`, [leagueId]);
    for (const row of calculations.rows) {
      const totals = row.team_totals as Record<string, unknown>;
      expect(totals[managerCId]).toBeUndefined();
      expect(JSON.stringify(row.breakdown)).not.toContain(managerCId);
      expect(JSON.stringify(row.breakdown)).not.toContain('Test Menajer C');
    }
    const awardLeak = await db.query(`select count(*)::int as c from public.weekly_awards where match_id = $1 and (details::text ilike '%Test Menajer C%' or details::text ilike '%Test Menajer C Yeni%')`, [match2Id]);
    expect(awardLeak.rows[0].c).toBe(0);
    const bestManagers = await db.query(`select count(*)::int as c from public.weekly_awards where match_id = $1 and award_type = 'best_fantasy_manager'`, [match2Id]);
    expect(bestManagers.rows[0].c).toBe(2);

    // Audit history keeps a generic deletion entry but no old/new name, email or actor id.
    const auditLeak = await db.query(
      `select count(*)::int as c from public.audit_logs
       where league_id = $1 and (
         summary ilike '%Test Menajer C%' or details::text ilike '%Test Menajer C%'
         or summary ilike '%Test Menajer C Yeni%' or details::text ilike '%Test Menajer C Yeni%'
         or lower(summary) like '%' || lower($2) || '%' or lower(details::text) like '%' || lower($2) || '%'
         or actor_user_id = $3 or entity_id = $3 or details::text ilike '%' || $3::text || '%'
       )`,
      [leagueId, managerCEmail, managerCId],
    );
    expect(auditLeak.rows[0].c).toBe(0);
    const deletionAudit = await db.query(`select actor_user_id, summary from public.audit_logs where league_id = $1 and action = 'account.deleted' order by created_at desc limit 1`, [leagueId]);
    expect(deletionAudit.rows[0]?.actor_user_id).toBeNull();
    expect(deletionAudit.rows[0]?.summary).toContain('hesabını kalıcı olarak sildi');

    // Leaderboards and revealed squads no longer include the deleted manager.
    const weekly2 = await admin.from('v_weekly_leaderboard').select('*').eq('match_id', match2Id);
    expect(weekly2.error).toBeNull();
    const weekly2Rows = (weekly2.data ?? []) as Array<{ user_id: string }>;
    expect(weekly2Rows).toHaveLength(3);
    expect(weekly2Rows.some((row) => row.user_id === managerCId)).toBe(false);
    const seasonAfter = await admin.from('v_season_leaderboard').select('*').eq('season_id', seasonId);
    expect(seasonAfter.error).toBeNull();
    const seasonAfterRows = (seasonAfter.data ?? []) as Array<{ user_id: string; rank: number }>;
    expect(seasonAfterRows).toHaveLength(3);
    expect(seasonAfterRows.some((row) => row.user_id === managerCId)).toBe(false);
    expect(seasonAfterRows.find((row) => row.user_id === managerAId)?.rank).toBe(1);
    expect(seasonAfterRows.find((row) => row.user_id === managerBId)?.rank).toBe(2);
    expect(seasonAfterRows.find((row) => row.user_id === adminId)?.rank).toBe(3);
    const revealed = await admin.from('v_revealed_fantasy_teams').select('user_id').eq('match_id', match2Id);
    expect(revealed.error).toBeNull();
    expect((revealed.data ?? []).some((row) => row.user_id === managerCId)).toBe(false);
  });
});
