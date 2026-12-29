/**
 * Creates the first administrator account for Baklava United FC.
 *
 * Usage:
 *   npm run bootstrap:admin -- <email> <password> "<Ad Soyad>"
 * or set ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_NAME in the environment/.env.
 *
 * Requires SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.
 * The service role key stays on this computer and is never bundled into the mobile app.
 */
import { createClient } from '@supabase/supabase-js';
import { fail, loadEnvFile, requireEnv } from './lib/env';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function findUserByEmail(admin: any, email: string) {
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    const found = data.users.find((user: { email?: string | null }) => (user.email ?? '').toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 200) return null;
    page += 1;
  }
}

async function main() {
  loadEnvFile();
  const url = process.env.SUPABASE_URL?.trim() || process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() || '';
  if (!url) fail('SUPABASE_URL veya EXPO_PUBLIC_SUPABASE_URL tanımlı değil. Önce .env dosyasını doldurun.');
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY', 'Supabase panelindeki service_role anahtarını .env dosyasına ekleyin; bu anahtar yalnızca sunucuda kullanılır.');

  const [argEmail, argPassword, ...nameParts] = process.argv.slice(2);
  const email = (argEmail || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = argPassword || process.env.ADMIN_PASSWORD || '';
  const fullName = (nameParts.join(' ') || process.env.ADMIN_NAME || '').trim();

  if (!email || !password || !fullName) {
    fail('Kullanım: npm run bootstrap:admin -- <email> <şifre> "<Ad Soyad>"\nVeya .env içinde ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME değerlerini tanımlayın.');
  }
  if (!EMAIL_RE.test(email)) fail('Geçerli bir e-posta adresi girin.');
  if (password.length < 8 || password.length > 72) fail('Şifre 8 ile 72 karakter arasında olmalıdır.');
  if (fullName.length < 2 || fullName.length > 60) fail('Ad soyad 2 ile 60 karakter arasında olmalıdır.');

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: league, error: leagueError } = await admin
    .from('leagues')
    .select('id, name')
    .eq('slug', 'baklava-united-fc')
    .maybeSingle();
  if (leagueError) fail(`Lig okunamadı: ${leagueError.message}`);
  if (!league) fail('Lig bulunamadı. Önce Supabase migration dosyalarını uygulayın (supabase db push).');

  const { data: existingAdmins, error: adminCheckError } = await admin
    .from('profiles')
    .select('id, email, full_name')
    .eq('league_id', league.id)
    .eq('role', 'admin')
    .eq('status', 'active');
  if (adminCheckError) fail(`Yönetici kontrolü yapılamadı: ${adminCheckError.message}`);
  if (existingAdmins && existingAdmins.length > 0) {
    fail(`Bu ligde zaten aktif bir yönetici var (${existingAdmins[0].email}). Başlangıç kurulumu yalnızca bir kez çalıştırılabilir.`);
  }

  let userId: string;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (created.user) {
    userId = created.user.id;
  } else {
    const alreadyExists = /already|registered|exists/i.test(createError?.message ?? '');
    if (!alreadyExists) fail(`Auth kullanıcısı oluşturulamadı: ${createError?.message ?? 'bilinmeyen hata'}`);
    const existing = await findUserByEmail(admin, email);
    if (!existing) fail('E-posta zaten kayıtlı görünüyor ancak kullanıcı bulunamadı.');
    userId = existing.id;
    const { data: profile, error: profileError } = await admin.from('profiles').select('role, league_id').eq('id', userId).maybeSingle();
    if (profileError) fail(`Profil okunamadı: ${profileError.message}`);
    if (profile && profile.role !== 'invited') {
      fail('Bu e-posta zaten bir lige kayıtlı. Başka bir e-posta adresi kullanın.');
    }
  }

  // The auth trigger creates the profile. Make sure it exists (for older projects).
  const { error: upsertError } = await admin.from('profiles').upsert(
    { id: userId, email, full_name: fullName, role: 'invited' },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (upsertError) fail(`Profil hazırlanamadı: ${upsertError.message}`);

  const { data: bootstrapped, error: bootstrapError } = await admin.rpc('bootstrap_initial_admin', {
    p_user_id: userId,
    p_league_id: league.id,
    p_full_name: fullName,
    p_player_id: null,
  });
  if (bootstrapError) fail(`İlk yönetici atanamadı: ${bootstrapError.message}`);

  const result = bootstrapped as { player_id?: string; full_name?: string } | null;
  console.log('\nİlk yönetici hesabı oluşturuldu.');
  console.log(`  Lig        : ${league.name}`);
  console.log(`  E-posta    : ${email}`);
  console.log(`  Ad Soyad   : ${result?.full_name ?? fullName}`);
  console.log(`  Eşleşen futbolcu kimliği: ${result?.player_id ?? '—'}`);
  console.log('\nŞimdi mobil uygulamada bu yöneticinin giriş koduyla giriş yapabilirsin. Kullanıcılar → Kodlar ekranından tüm oyuncuların giriş kodlarını görebilir ve paylaşabilirsin.');
  console.log('Şifreyi bu terminal çıktısında saklamayın; güvenli bir parola yöneticisinde tutun.\n');
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
