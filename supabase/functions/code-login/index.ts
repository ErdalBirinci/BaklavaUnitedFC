// Baklava United FC — code-login Edge Function
// Exchanges a player's persistent login code for a Supabase session token hash.
// No email or password is needed. The service role key never reaches the client.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' };

function reply(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

interface PlayerRow {
  id: string;
  league_id: string;
  full_name: string;
  is_active: boolean;
}

interface ProfileRow {
  id: string;
  email: string;
  role: string;
  status: string;
  league_id: string | null;
  player_id: string | null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ ok: false, error: 'Yalnızca POST desteklenir.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return reply({ ok: false, error: 'Sunucu yapılandırması eksik.' }, 500);
  }

  let code = '';
  try {
    const body = (await req.json()) as { code?: unknown };
    code = String(body.code ?? '').replace(/\s+/g, '').toUpperCase();
  } catch {
    return reply({ ok: false, error: 'Geçersiz istek.' }, 400);
  }
  if (!/^[A-Z0-9]{10}$/.test(code)) {
    return reply({ ok: false, error: 'Giriş kodu 10 karakter olmalıdır.' });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: codeRow, error: codeError } = await admin
    .from('login_codes')
    .select('player_id, league_id, players(id, league_id, full_name, is_active)')
    .eq('code', code)
    .maybeSingle();

  if (codeError) {
    console.error('code-login lookup failed', codeError.message);
    return reply({ ok: false, error: 'Giriş kodu kontrol edilemedi. Lütfen tekrar deneyin.' }, 500);
  }
  if (!codeRow) {
    return reply({ ok: false, error: 'Giriş kodu geçersiz. Kodu kontrol edip tekrar deneyin.' });
  }

  const rawPlayer = (codeRow as { players?: PlayerRow | PlayerRow[] }).players;
  const player = Array.isArray(rawPlayer) ? rawPlayer[0] : rawPlayer;
  if (!player) {
    return reply({ ok: false, error: 'Bu koda bağlı oyuncu bulunamadı.' });
  }

  const { data: existingProfile, error: profileError } = await admin
    .from('profiles')
    .select('id, email, role, status, league_id, player_id')
    .eq('player_id', player.id)
    .maybeSingle();

  if (profileError) {
    console.error('code-login profile lookup failed', profileError.message);
    return reply({ ok: false, error: 'Hesap bilgisi kontrol edilemedi. Lütfen tekrar deneyin.' }, 500);
  }

  let loginEmail = '';

  if (existingProfile) {
    const profile = existingProfile as ProfileRow;
    if (profile.status !== 'active') {
      return reply({ ok: false, error: 'Bu hesap devre dışı bırakılmış.' });
    }
    if (profile.role === 'invited' || !profile.email) {
      return reply({ ok: false, error: 'Hesap henüz lige bağlanmamış.' });
    }
    const { data: membership } = await admin
      .from('league_members')
      .select('is_active')
      .eq('user_id', profile.id)
      .eq('league_id', player.league_id)
      .maybeSingle();
    if (!membership || membership.is_active === false) {
      return reply({ ok: false, error: 'Bu hesabın lig erişimi kapatılmış.' });
    }
    loginEmail = profile.email;
  } else {
    if (!player.is_active) {
      return reply({ ok: false, error: 'Bu oyuncu için giriş açık değil.' });
    }

    const syntheticEmail = `player-${player.id}@login.baklava-united.local`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: syntheticEmail,
      password: `${crypto.randomUUID()}Aa1!`,
      email_confirm: true,
      user_metadata: { full_name: player.full_name },
    });
    if (createError || !created.user) {
      console.error('code-login create user failed', createError?.message);
      return reply({ ok: false, error: 'Kullanıcı hesabı oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
    }

    const userId = created.user.id;
    const { error: updateError } = await admin
      .from('profiles')
      .update({
        league_id: player.league_id,
        player_id: player.id,
        full_name: player.full_name,
        role: 'manager',
        status: 'active',
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);
    if (updateError) {
      console.error('code-login profile update failed', updateError.message);
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return reply({ ok: false, error: 'Kullanıcı profili oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
    }

    const { error: memberError } = await admin
      .from('league_members')
      .upsert(
        { league_id: player.league_id, user_id: userId, role: 'manager', is_active: true },
        { onConflict: 'league_id,user_id' },
      );
    if (memberError) {
      console.error('code-login membership failed', memberError.message);
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return reply({ ok: false, error: 'Lig üyeliği oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
    }

    loginEmail = syntheticEmail;
  }

  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: loginEmail,
  });
  if (linkError || !linkData?.properties?.hashed_token) {
    console.error('code-login generate link failed', linkError?.message);
    return reply({ ok: false, error: 'Oturum başlatılamadı. Lütfen tekrar deneyin.' }, 500);
  }

  return reply({
    ok: true,
    token_hash: linkData.properties.hashed_token,
    type: 'magiclink',
    player_name: player.full_name,
  });
});
