import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Notice,
  OfflineNotice,
  PillTabs,
  Screen,
  StackHeader,
  type Tone,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { formatShortDateTimeTR } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { AuditLogRow, Profile } from '@/lib/types';

interface AuditData {
  logs: AuditLogRow[];
  profiles: Array<Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>>;
}

async function loadAuditData(): Promise<AuditData> {
  const [logsRes, profilesRes] = await Promise.all([
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(300),
    supabase.from('profiles').select('id, full_name, email, role'),
  ]);
  if (logsRes.error) throw logsRes.error;
  if (profilesRes.error) throw profilesRes.error;
  return {
    logs: (logsRes.data ?? []) as AuditLogRow[],
    profiles: (profilesRes.data ?? []) as Array<Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>>,
  };
}

const ACTION_LABELS: Record<string, string> = {
  'league.bootstrapped': 'Lig kuruldu',
  'invitation.created': 'Davet oluşturuldu',
  'invitation.revoked': 'Davet iptal edildi',
  'member.role_changed': 'Rol değiştirildi',
  'member.activated': 'Üye etkinleştirildi',
  'member.deactivated': 'Üye devre dışı bırakıldı',
  'player.created': 'Futbolcu eklendi',
  'player.updated': 'Futbolcu güncellendi',
  'season.created': 'Sezon oluşturuldu',
  'season.updated': 'Sezon güncellendi',
  'season.activated': 'Sezon aktif yapıldı',
  'settings.updated': 'Ayarlar güncellendi',
  'notification.sent': 'Duyuru gönderildi',
  'match.created': 'Maç oluşturuldu',
  'match.updated': 'Maç güncellendi',
  'match.status_changed': 'Maç durumu değişti',
  'match.stats_saved': 'İstatistik taslağı kaydedildi',
  'match.stats_submitted': 'İstatistikler onaya gönderildi',
  'match.approved': 'Maç onaylandı',
  'match.recalculated': 'Puanlar yeniden hesaplandı',
  'match.recalculated_no_change': 'Puanlar kontrol edildi (değişiklik yok)',
  'roster.reopened': 'Kadro penceresi yeniden açıldı',
  'roster.reopened_override': 'Kadro penceresi istisnai olarak açıldı',
  'account.deleted': 'Hesap kalıcı olarak silindi',
};

const PREFIX_LABELS: Record<string, string> = {
  match: 'Maç',
  invitation: 'Davet',
  member: 'Üye',
  player: 'Futbolcu',
  season: 'Sezon',
  settings: 'Ayarlar',
  notification: 'Bildirim',
  league: 'Lig',
  roster: 'Kadro',
  fantasy: 'Kadro',
  team: 'Kadro',
};

function prefixOf(action: string): string {
  return action.split('.')[0] ?? 'diger';
}

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

function actionTone(action: string): Tone {
  const prefix = prefixOf(action);
  if (prefix === 'match') {
    if (action.includes('approved')) return 'green';
    if (action.includes('recalculated')) return 'info';
    if (action.includes('stats_submitted')) return 'warning';
    return 'gold';
  }
  if (prefix === 'member' || prefix === 'invitation') return 'gold';
  if (prefix === 'roster') return 'warning';
  if (prefix === 'notification') return 'info';
  return 'muted';
}

export default function AdminAuditScreen() {
  const { data, loading, error, refreshing, refresh, stale } = useQuery<AuditData>('admin-audit', loadAuditData);
  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const profilesById = useMemo(() => {
    const map: Record<string, Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>> = {};
    for (const profile of data?.profiles ?? []) map[profile.id] = profile;
    return map;
  }, [data?.profiles]);

  const categoryOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const log of data?.logs ?? []) {
      const prefix = prefixOf(log.action);
      counts[prefix] = (counts[prefix] ?? 0) + 1;
    }
    return [
      { label: 'Tümü', value: 'all', count: data?.logs.length ?? 0 },
      ...Object.keys(counts)
        .sort()
        .map((prefix) => ({ label: PREFIX_LABELS[prefix] ?? prefix, value: prefix, count: counts[prefix] })),
    ];
  }, [data?.logs]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('tr-TR');
    return (data?.logs ?? []).filter((log) => {
      if (category !== 'all' && prefixOf(log.action) !== category) return false;
      if (!term) return true;
      const actor = log.actor_user_id ? profilesById[log.actor_user_id]?.full_name ?? '' : '';
      return (
        log.summary.toLocaleLowerCase('tr-TR').includes(term) ||
        actionLabel(log.action).toLocaleLowerCase('tr-TR').includes(term) ||
        log.action.toLocaleLowerCase('tr-TR').includes(term) ||
        actor.toLocaleLowerCase('tr-TR').includes(term)
      );
    });
  }, [data?.logs, category, search, profilesById]);

  const header = <StackHeader title="İşlem Geçmişi" subtitle="Tüm yönetici ve sistem işlemleri" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="İşlem geçmişi yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'İşlem geçmişi yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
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

        <Notice
          tone="info"
          icon="receipt-outline"
          message="Maç oluşturma, istatistik kaydetme, onay, yeniden hesaplama, kadro penceresi açma, rol değişikliği, davet, futbolcu, sezon ve ayar işlemleri burada gerekçe ve eski/yeni değerlerle birlikte saklanır. Kayıtlar silinmez."
        />

        <Input
          value={search}
          onChangeText={setSearch}
          placeholder="İşlem, açıklama veya kişi ara"
          icon="search-outline"
          autoCapitalize="none"
          returnKeyType="search"
        />

        <PillTabs options={categoryOptions} value={category} onChange={setCategory} />

        <Text style={[type.small, { marginBottom: spacing.xs }]}>{filtered.length} kayıt gösteriliyor · En yeni işlem en üstte</Text>

        {filtered.length === 0 ? (
          <EmptyState icon="receipt-outline" title="Kayıt Bulunamadı" message={data.logs.length === 0 ? 'Henüz işlem geçmişi kaydı yok. Yönetici işlemleri yapıldıkça burada görünür.' : 'Arama veya filtreyle eşleşen kayıt yok.'} />
        ) : (
          filtered.map((log) => {
            const actor = log.actor_user_id ? profilesById[log.actor_user_id] : null;
            const open = expandedId === log.id;
            let detailsText = '';
            if (log.details && Object.keys(log.details).length > 0) {
              try {
                detailsText = JSON.stringify(log.details, null, 2);
              } catch {
                detailsText = String(log.details);
              }
            }
            return (
              <Card key={log.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                  <Badge label={actionLabel(log.action)} tone={actionTone(log.action)} size="sm" />
                  <View style={{ flex: 1 }} />
                  <Text style={[type.small, { color: colors.dim }]}>{formatShortDateTimeTR(log.created_at)}</Text>
                </View>
                <Text style={[type.body, { fontSize: 14, lineHeight: 20 }]}>{log.summary}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 5 }}>
                  <Ionicons name="person-outline" size={12} color={colors.dim} />
                  <Text style={[type.small, { color: colors.dim, marginLeft: 4, flex: 1 }]}>
                    {actor ? `${actor.full_name}${actor.role === 'admin' ? ' (Yönetici)' : ''}` : log.actor_user_id ? 'Kullanıcı' : 'Sistem / otomatik'}
                  </Text>
                  {detailsText ? (
                    <Button
                      title={open ? 'Detayı Gizle' : 'Detayları Gör'}
                      icon={open ? 'chevron-up-outline' : 'code-slash-outline'}
                      variant="ghost"
                      size="sm"
                      fullWidth={false}
                      onPress={() => setExpandedId(open ? null : log.id)}
                    />
                  ) : null}
                </View>
                {open && detailsText ? (
                  <View style={styles.detailsBox}>
                    <Text selectable style={styles.detailsText}>{detailsText}</Text>
                  </View>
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
  detailsBox: { marginTop: spacing.xs, backgroundColor: 'rgba(7,16,11,0.55)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSoft, padding: spacing.sm },
  detailsText: { fontFamily: font.mono, fontSize: 11, lineHeight: 16, color: colors.goldSoft },
});
