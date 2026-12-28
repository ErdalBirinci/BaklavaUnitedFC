// Baklava United FC — send-push Edge Function
// Delivers queued in-app notifications to active Expo push tokens.
// Triggered by pg_cron via pg_net with the service role key, or manually by an administrator.
// Never expose the service role key to the mobile app.
import { createClient } from 'npm:@supabase/supabase-js@2';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 5;
const WINDOW_HOURS = 48;

interface NotificationRow {
  id: string;
  user_id: string;
  match_id: string | null;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  push_attempts: number | null;
}

interface PushTokenRow {
  id: string;
  user_id: string;
  expo_push_token: string;
  platform: string | null;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string; [key: string]: unknown };
}

const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8' };

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Yalnızca POST desteklenir.' }), { status: 405, headers: jsonHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Sunucu yapılandırması eksik: SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY yok.' }), { status: 500, headers: jsonHeaders });
  }

  const authHeader = req.headers.get('authorization') ?? req.headers.get('Authorization') ?? '';
  const expected = `Bearer ${serviceRoleKey}`;
  const apikey = req.headers.get('apikey') ?? '';
  if (authHeader !== expected && apikey !== serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Yetkisiz istek. Bu fonksiyon yalnızca servis anahtarıyla çağrılabilir.' }), { status: 401, headers: jsonHeaders });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const since = new Date(Date.now() - WINDOW_HOURS * 3600 * 1000).toISOString();

  const { data: notificationData, error: notificationError } = await supabase
    .from('notifications')
    .select('id, user_id, match_id, type, title, body, data, push_attempts')
    .is('push_sent_at', null)
    .lt('push_attempts', MAX_ATTEMPTS)
    .gt('created_at', since)
    .order('created_at', { ascending: true })
    .limit(100);

  if (notificationError) {
    return new Response(JSON.stringify({ error: notificationError.message }), { status: 500, headers: jsonHeaders });
  }

  const notifications = (notificationData ?? []) as NotificationRow[];
  if (notifications.length === 0) {
    return new Response(JSON.stringify({ ok: true, processed: 0, sent: 0, message: 'Bekleyen push bildirimi yok.' }), { status: 200, headers: jsonHeaders });
  }

  const userIds = [...new Set(notifications.map((row) => row.user_id))];
  const { data: tokenData, error: tokenError } = await supabase
    .from('push_tokens')
    .select('id, user_id, expo_push_token, platform')
    .in('user_id', userIds)
    .eq('is_active', true);

  if (tokenError) {
    return new Response(JSON.stringify({ error: tokenError.message }), { status: 500, headers: jsonHeaders });
  }

  const tokens = (tokenData ?? []) as PushTokenRow[];
  const tokensByUser: Record<string, PushTokenRow[]> = {};
  for (const token of tokens) {
    if (!token.expo_push_token || !/^Expo(nent)?PushToken\[.+\]$/.test(token.expo_push_token)) continue;
    (tokensByUser[token.user_id] ??= []).push(token);
  }

  const nowIso = new Date().toISOString();
  let processed = 0;
  let sent = 0;
  let failed = 0;
  let noDevice = 0;
  const invalidTokenIds = new Set<string>();

  for (const notification of notifications) {
    processed += 1;
    const attempts = (notification.push_attempts ?? 0) + 1;
    const userTokens = tokensByUser[notification.user_id] ?? [];

    if (userTokens.length === 0) {
      noDevice += 1;
      await supabase
        .from('notifications')
        .update({ push_sent_at: nowIso, push_attempts: attempts, push_error: null })
        .eq('id', notification.id);
      continue;
    }

    const payloadData: Record<string, unknown> = {
      ...(notification.data ?? {}),
      notificationId: notification.id,
      type: notification.type,
      matchId: notification.match_id ?? (notification.data?.match_id as string | undefined) ?? null,
    };

    const messages = userTokens.map((token) => ({
      to: token.expo_push_token,
      title: notification.title,
      body: notification.body,
      data: payloadData,
      sound: 'default',
      priority: 'high',
      channelId: 'default',
      badge: 1,
    }));

    const tickets: ExpoTicket[] = [];
    let requestError: string | null = null;

    for (const batch of chunk(messages, BATCH_SIZE)) {
      try {
        const response = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Accept-Encoding': 'gzip, deflate',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(batch),
        });
        const text = await response.text();
        if (!response.ok) {
          requestError = `Expo Push API hatası (${response.status}): ${text.slice(0, 180)}`;
          break;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          requestError = 'Expo Push API yanıtı okunamadı.';
          break;
        }
        const data = (parsed as { data?: ExpoTicket | ExpoTicket[] })?.data;
        if (Array.isArray(data)) tickets.push(...data);
        else if (data) tickets.push(data);
      } catch (error) {
        requestError = error instanceof Error ? error.message : 'Expo Push API isteği başarısız.';
        break;
      }
    }

    const okTickets = tickets.filter((ticket) => ticket?.status === 'ok').length;
    const errorMessages: string[] = [];
    tickets.forEach((ticket, index) => {
      if (ticket?.status === 'error') {
        const detail = ticket.details?.error ?? ticket.message ?? 'Bilinmeyen push hatası';
        errorMessages.push(detail);
        if (detail === 'DeviceNotRegistered' || detail === 'InvalidCredentials' || detail === 'MismatchSenderId') {
          const token = userTokens[index];
          if (token && detail === 'DeviceNotRegistered') invalidTokenIds.add(token.id);
        }
      }
    });

    if (requestError) errorMessages.push(requestError);
    sent += okTickets;

    const totalErrors = errorMessages.length;
    if (okTickets > 0) {
      // At least one device received the notification; deactivate dead tokens separately.
      const update: Record<string, unknown> = {
        push_sent_at: nowIso,
        push_attempts: attempts,
        push_error: totalErrors > 0 ? `Bazı cihazlara iletilemedi: ${[...new Set(errorMessages)].join(', ').slice(0, 400)}` : null,
      };
      await supabase.from('notifications').update(update).eq('id', notification.id);
    } else {
      failed += 1;
      const errorText = [...new Set(errorMessages)].join(', ').slice(0, 500) || 'Push bildirimi hiçbir cihaza iletilemedi.';
      const reachedMax = attempts >= MAX_ATTEMPTS;
      await supabase
        .from('notifications')
        .update({
          // Keep push_sent_at null while retries remain; stop retrying after MAX_ATTEMPTS.
          push_sent_at: reachedMax ? nowIso : null,
          push_attempts: attempts,
          push_error: errorText,
        })
        .eq('id', notification.id);
    }
  }

  if (invalidTokenIds.size > 0) {
    const ids = [...invalidTokenIds];
    await supabase.from('push_tokens').update({ is_active: false, updated_at: nowIso }).in('id', ids);
  }

  return new Response(
    JSON.stringify({ ok: true, processed, sent, failed, no_device: noDevice, deactivated_tokens: invalidTokenIds.size }),
    { status: 200, headers: jsonHeaders },
  );
});
