import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Button,
  Card,
  Chip,
  ErrorState,
  Input,
  LoadingState,
  Notice,
  OfflineNotice,
  Screen,
  SectionTitle,
  SelectField,
  StackHeader,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { formatShortDateTimeTR } from '@/lib/format';
import { colors, spacing, type } from '@/lib/theme';
import type { LeagueSettings, NotificationRow, Profile } from '@/lib/types';

interface NotificationsAdminData {
  settings: LeagueSettings | null;
  profiles: Profile[];
  notifications: NotificationRow[];
}

async function loadNotificationsAdmin(): Promise<NotificationsAdminData> {
  const [settingsRes, profilesRes, notificationsRes] = await Promise.all([
    supabase.from('league_settings').select('*').limit(1).maybeSingle(),
    supabase.from('profiles').select('*').not('league_id', 'is', null),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100),
  ]);
  if (settingsRes.error) throw settingsRes.error;
  if (profilesRes.error) throw profilesRes.error;
  if (notificationsRes.error) throw notificationsRes.error;
  return {
    settings: (settingsRes.data as LeagueSettings | null) ?? null,
    profiles: (profilesRes.data ?? []) as Profile[],
    notifications: (notificationsRes.data ?? []) as NotificationRow[],
  };
}

const QUICK_TEMPLATES = [
  {
    label: 'Kadro Hatırlatması',
    title: 'Kadro Kilidine Son Hatırlatma',
    body: 'Kadronu tamamlamayı unutma. Kadro kilidine kadar 7 futbolcu ve 1 kaptan seçebilirsin.',
  },
  {
    label: 'Maç Günü',
    title: 'Maç Günü Hatırlatması',
    body: 'Bu akşam maç var! Kadron kilitlendi. Maç 21.00-22.00 arasında oynanacak (Helsinki saati).',
  },
  {
    label: 'Sonuçlar Açıklandı',
    title: 'Haftalık Sonuçlar Açıklandı',
    body: 'Bu haftanın resmi sonuçları ve fantasy puanları açıklandı. Puan detayını uygulamadan görebilirsin.',
  },
];

function typeLabel(type: string): string {
  switch (type) {
    case 'new_match':
      return 'Yeni Maç';
    case 'deadline_reminder':
      return 'Hatırlatma';
    case 'roster_locked':
      return 'Kadro Kilidi';
    case 'roster_reopened':
      return 'Kadro Açıldı';
    case 'results':
      return 'Sonuçlar';
    case 'weekly_score':
      return 'Haftalık Puan';
    case 'score_recalculated':
      return 'Puan Güncellemesi';
    case 'match_status':
      return 'Maç Durumu';
    case 'admin':
      return 'Yönetici Duyurusu';
    default:
      return 'Bildirim';
  }
}

export default function AdminNotificationsScreen() {
  const router = useRouter();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<NotificationsAdminData>('admin-notifications', loadNotificationsAdmin);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [recipient, setRecipient] = useState<string>('all');
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [filter, setFilter] = useState<'all' | 'admin' | 'automatic'>('all');

  const activeMembers = useMemo(
    () => (data?.profiles ?? []).filter((profile) => profile.status === 'active' && (profile.role === 'manager' || profile.role === 'admin')).sort((a, b) => a.full_name.localeCompare(b.full_name, 'tr')),
    [data?.profiles],
  );

  const profilesById = useMemo(() => {
    const map: Record<string, Profile> = {};
    for (const profile of data?.profiles ?? []) map[profile.id] = profile;
    return map;
  }, [data?.profiles]);

  const recipientOptions = useMemo(
    () => [
      { label: `Tüm aktif üyeler (${activeMembers.length} kişi)`, value: 'all', description: 'Ligdeki tüm aktif yöneticilere gönderilir' },
      ...activeMembers.map((profile) => ({ label: profile.full_name, value: profile.id, description: profile.email })),
    ],
    [activeMembers],
  );

  const notificationsEnabled = data?.settings?.notifications_enabled ?? false;
  const visibleNotifications = useMemo(() => {
    const list = data?.notifications ?? [];
    if (filter === 'all') return list;
    if (filter === 'admin') return list.filter((row) => row.type === 'admin');
    return list.filter((row) => row.type !== 'admin');
  }, [data?.notifications, filter]);

  const sendNotification = () => {
    setFormError(null);
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (trimmedTitle.length < 1 || trimmedTitle.length > 120) {
      setFormError('Bildirim başlığı 1 ile 120 karakter arasında olmalıdır.');
      return;
    }
    if (trimmedBody.length < 1 || trimmedBody.length > 1000) {
      setFormError('Bildirim metni 1 ile 1000 karakter arasında olmalıdır.');
      return;
    }
    const targetName = recipient === 'all' ? `Tüm aktif üyeler (${activeMembers.length} kişi)` : profilesById[recipient]?.full_name ?? 'Seçili üye';
    Alert.alert('Bildirimi Gönder', `“${trimmedTitle}” bildirimi ${targetName} için gönderilsin mi?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Gönder',
        onPress: async () => {
          setSending(true);
          try {
            const { data: result, error: rpcError } = await supabase.rpc('admin_send_notification', {
              p_title: trimmedTitle,
              p_body: trimmedBody,
              p_user_id: recipient === 'all' ? null : recipient,
              p_type: 'admin',
            });
            if (rpcError) throw rpcError;
            const count = (result as { recipient_count?: number } | null)?.recipient_count ?? 0;
            setTitle('');
            setBody('');
            setRecipient('all');
            await refresh();
            Alert.alert('Bildirim Gönderildi', `${count} kişiye uygulama içi bildirimi oluşturuldu. Push teslimi, kayıtlı cihazlara zamanlanmış görev ve send-push fonksiyonu ile iletilir.`);
          } catch (err) {
            setFormError(getErrorMessage(err, 'Bildirim gönderilemedi. Lütfen tekrar deneyin.'));
          } finally {
            setSending(false);
          }
        },
      },
    ]);
  };

  const header = <StackHeader title="Bildirim Yönetimi" subtitle="Duyuru gönder ve bildirim geçmişini incele" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Bildirimler yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Bildirim yönetimi yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        {!notificationsEnabled ? (
          <Notice
            tone="warning"
            icon="notifications-off-outline"
            title="Bildirimler kapalı"
            message="Uygulama ayarlarında bildirimler kapalı olduğu için yeni bildirim gönderilemez ve otomatik bildirimler oluşmaz. Önce ayarlardan bildirimleri açın."
            actionLabel="Ayarlara Git"
            onAction={() => router.push('/admin/ayarlar')}
          />
        ) : (
          <Notice
            tone="info"
            icon="notifications-outline"
            title="Otomatik bildirimler"
            message="Yeni maç oluşturma, kadro kilidine 24 saat ve 1 saat kalması, kadro kilidi, sonuçların açıklanması ve puan güncellemeleri sistem tarafından otomatik bildirilir. Buradan tüm üyelere tek seferde veya tek bir üyeye duyuru gönderebilirsin."
          />
        )}

        <SectionTitle title="Toplu Duyuru Gönder" subtitle="Tüm aktif üyelere tek seferde" />
        <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
          {formError ? <Notice tone="danger" icon="alert-circle-outline" message={formError} /> : null}
          <View style={styles.filterRow}>
            {QUICK_TEMPLATES.map((template) => (
              <Chip
                key={template.label}
                label={template.label}
                disabled={!notificationsEnabled}
                onPress={() => {
                  setTitle(template.title);
                  setBody(template.body);
                  setFormError(null);
                }}
              />
            ))}
          </View>
          <SelectField
            label="Alıcı"
            value={recipient}
            options={recipientOptions}
            onChange={setRecipient}
            helper="Yalnızca aktif üyeler listelenir. Devre dışı hesaplara bildirim gönderilmez."
            disabled={!notificationsEnabled}
          />
          <Input
            label={`Başlık (${title.trim().length}/120)`}
            value={title}
            onChangeText={setTitle}
            placeholder="Örn. Bu Cuma maç saati değişti"
            icon="text-outline"
            maxLength={120}
            editable={notificationsEnabled}
          />
          <Input
            label={`Mesaj (${body.trim().length}/1000)`}
            value={body}
            onChangeText={setBody}
            placeholder="Üyelere iletilecek mesajı yazın."
            multiline
            numberOfLines={4}
            maxLength={1000}
            inputStyle={{ minHeight: 100, textAlignVertical: 'top' }}
            editable={notificationsEnabled}
            helper="Türkçe karakterler desteklenir. Mesaj hem uygulama içi bildirimlerde hem push bildiriminde görünür."
          />
          <Button
            title={recipient === 'all' ? `Tüm Üyelere Gönder (${activeMembers.length})` : 'Seçili Üyeye Gönder'}
            icon="send-outline"
            onPress={sendNotification}
            loading={sending}
            disabled={!notificationsEnabled || sending || activeMembers.length === 0}
          />
          {activeMembers.length === 0 ? <Text style={[type.small, { marginTop: spacing.xs }]}>Gönderilebilecek aktif üye bulunmuyor.</Text> : null}
        </Card>

        <SectionTitle title="Bildirim Geçmişi" subtitle="Son 100 bildirim kaydı" />
        <View style={styles.filterRow}>
          <Button title="Tümü" variant={filter === 'all' ? 'primary' : 'secondary'} size="sm" onPress={() => setFilter('all')} style={{ flex: 1 }} />
          <Button title="Yönetici Duyuruları" variant={filter === 'admin' ? 'primary' : 'secondary'} size="sm" onPress={() => setFilter('admin')} style={{ flex: 1 }} />
          <Button title="Otomatik" variant={filter === 'automatic' ? 'primary' : 'secondary'} size="sm" onPress={() => setFilter('automatic')} style={{ flex: 1 }} />
        </View>

        {visibleNotifications.length === 0 ? (
          <Card><Text style={[type.bodyMuted, { textAlign: 'center' }]}>Bu filtrede bildirim kaydı yok.</Text></Card>
        ) : (
          visibleNotifications.map((row) => {
            const profile = row.user_id ? profilesById[row.user_id] : null;
            const pushState = row.push_sent_at ? 'sent' : row.push_error ? 'error' : 'pending';
            return (
              <Card key={row.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                  <Badge label={typeLabel(row.type)} tone={row.type === 'admin' ? 'gold' : 'muted'} size="sm" />
                  <View style={{ flex: 1 }} />
                  <Badge
                    label={pushState === 'sent' ? 'Push Gönderildi' : pushState === 'error' ? 'Push Hatası' : 'Push Kuyrukta'}
                    tone={pushState === 'sent' ? 'green' : pushState === 'error' ? 'danger' : 'warning'}
                    size="sm"
                  />
                </View>
                <Text style={type.h3} numberOfLines={2}>{row.title}</Text>
                <Text style={[type.bodyMuted, { marginTop: 3 }]}>{row.body}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  <Ionicons name="person-outline" size={12} color={colors.dim} />
                  <Text style={[type.small, { color: colors.dim }]}>{profile?.full_name ?? row.user_id ?? 'Sistem'}</Text>
                  <Text style={[type.small, { color: colors.dim }]}>· {formatShortDateTimeTR(row.created_at)}</Text>
                </View>
                {row.push_error ? <Text style={[type.small, { color: colors.warning, marginTop: 4 }]}>Push hatası: {row.push_error.length > 160 ? `${row.push_error.slice(0, 160)}…` : row.push_error}</Text> : null}
                {!row.push_sent_at && !row.push_error && (row.push_attempts ?? 0) > 0 ? (
                  <Text style={[type.small, { color: colors.dim, marginTop: 4 }]}>Push denemesi: {row.push_attempts}</Text>
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  filterRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
});
