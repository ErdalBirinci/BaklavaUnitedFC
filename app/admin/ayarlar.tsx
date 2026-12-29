import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  KeyValueRow,
  LoadingState,
  Notice,
  OfflineNotice,
  Screen,
  SectionTitle,
  StackHeader,
  ToggleRow,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { colors, spacing, type } from '@/lib/theme';
import type { League, LeagueSettings } from '@/lib/types';

interface SettingsData {
  league: League | null;
  settings: LeagueSettings | null;
}

async function loadSettingsData(): Promise<SettingsData> {
  const [leagueRes, settingsRes] = await Promise.all([
    supabase.from('leagues').select('*').limit(1).maybeSingle(),
    supabase.from('league_settings').select('*').limit(1).maybeSingle(),
  ]);
  if (leagueRes.error) throw leagueRes.error;
  if (settingsRes.error) throw settingsRes.error;
  return {
    league: (leagueRes.data as League | null) ?? null,
    settings: (settingsRes.data as LeagueSettings | null) ?? null,
  };
}

export default function AdminSettingsScreen() {
  const { data, loading, error, refreshing, refresh, stale } = useQuery<SettingsData>('admin-settings', loadSettingsData);
  const [leagueName, setLeagueName] = useState('');
  const [description, setDescription] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data || initialized) return;
    setLeagueName(data.league?.name ?? 'Baklava United FC');
    setDescription(data.league?.description ?? '');
    setNotificationsEnabled(data.settings?.notifications_enabled ?? true);
    setInitialized(true);
  }, [data, initialized]);

  const dirty =
    !!data && (leagueName.trim() !== (data.league?.name ?? '') || description.trim() !== (data.league?.description ?? '') || notificationsEnabled !== (data.settings?.notifications_enabled ?? true));

  const save = async () => {
    setFormError(null);
    const name = leagueName.trim();
    if (name.length < 2 || name.length > 80) {
      setFormError('Lig adı 2 ile 80 karakter arasında olmalıdır.');
      return;
    }
    if (description.trim().length > 500) {
      setFormError('Lig açıklaması en fazla 500 karakter olabilir.');
      return;
    }
    if (data?.settings?.notifications_enabled && !notificationsEnabled) {
      Alert.alert(
        'Bildirimleri Kapat',
        'Bildirimleri kapatmak istediğine emin misin? Kapalıyken yeni maç, kadro kilidi, sonuç ve yönetici duyuru bildirimleri oluşturulmaz; üyeler push bildirimi almaz.',
        [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Kapat ve Kaydet', style: 'destructive', onPress: () => persist() },
        ],
      );
      return;
    }
    persist();
  };

  const persist = async () => {
    setSaving(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_update_league_settings', {
        p_name: leagueName.trim(),
        p_description: description.trim() || null,
        p_notifications_enabled: notificationsEnabled,
      });
      if (rpcError) throw rpcError;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await refresh();
      setInitialized(false);
      Alert.alert('Ayarlar Kaydedildi', 'Lig bilgileri ve bildirim tercihi güncellendi ve işlem geçmişine kaydedildi.');
    } catch (err) {
      setFormError(getErrorMessage(err, 'Ayarlar kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setSaving(false);
    }
  };

  const header = <StackHeader title="Uygulama Ayarları" subtitle="Lig, bildirimler ve sabit kurallar" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Ayarlar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Ayarlar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  const settings = data.settings;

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

        <SectionTitle title="Lig Profili" subtitle="Uygulamada görünen lig adı ve açıklaması" />
        <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
          {formError ? <Notice tone="danger" icon="alert-circle-outline" message={formError} /> : null}
          {!data.league ? <Notice tone="warning" icon="alert-circle-outline" message="Lig kaydı bulunamadı. Başlangıç migration’larının uygulandığından emin olun." /> : null}
          <Input label="Lig Adı" value={leagueName} onChangeText={setLeagueName} placeholder="Baklava United FC" icon="shield-outline" maxLength={80} helper="Uygulama adı ve marka sabittir: Baklava United FC. Bu alan lig başlığını belirler." />
          <Input
            label={`Lig Açıklaması (${description.trim().length}/500)`}
            value={description}
            onChangeText={setDescription}
            placeholder="Lig hakkında kısa bir açıklama"
            multiline
            numberOfLines={3}
            maxLength={500}
            inputStyle={{ minHeight: 76, textAlignVertical: 'top' }}
          />
          <ToggleRow
            label="Bildirimler açık"
            description="Kapalıyken otomatik bildirimler (yeni maç, hatırlatma, kadro kilidi, sonuçlar, puan güncellemeleri) ve yönetici duyuruları oluşturulmaz."
            value={notificationsEnabled}
            onValueChange={setNotificationsEnabled}
          />
          <Button title="Ayarları Kaydet" icon="save-outline" onPress={save} loading={saving} disabled={!dirty || saving} style={{ marginTop: spacing.xs }} />
          {!dirty ? <Text style={[type.small, { marginTop: spacing.xs }]}>Kaydedilmemiş değişiklik yok.</Text> : null}
        </Card>

        <SectionTitle title="Sabit Oyun Kuralları" subtitle="Bu değerler lig ayarlarından değiştirilemez" />
        <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
            <Badge label="Resmi Kural" tone="gold" size="sm" />
            <Text style={[type.small, { marginLeft: spacing.xs }]}>Ürün tanımıyla sabitlenmiştir</Text>
          </View>
          <KeyValueRow label="Uygulama adı" value="Baklava United FC" strong />
          <KeyValueRow label="Fantasy kadro büyüklüğü" value={`${settings?.squad_size ?? 7} futbolcu`} strong />
          <KeyValueRow label="Kaptan sayısı" value="1 kaptan" strong />
          <KeyValueRow label="Kaptan çarpanı" value="1,5x" strong />
          <KeyValueRow label="Galibiyet bonusu (oynayan)" value="+4 puan" strong />
          <KeyValueRow label="Gol" value="+3 puan" strong />
          <KeyValueRow label="Asist" value="+2 puan" strong />
          <KeyValueRow label="Kadro son tarihi" value="Her Perşembe 15:00" strong />
          <KeyValueRow label="Saat dilimi" value={`${settings?.timezone ?? 'Europe/Helsinki'} (otomatik yaz saati)`} />
          <KeyValueRow label="Lig türü" value="Özel lig · giriş kodu zorunlu" />
          <KeyValueRow label="Üye kapasitesi" value={`${settings?.max_members ?? 25} yönetici`} />
          <KeyValueRow label="Sanal bütçe" value="Yok" />
          <KeyValueRow label="Beraberlikte galibiyet bonusu" value="Verilmez" />
          <KeyValueRow label="Eksik kadro" value="Otomatik doldurulmaz · 0 puan" />
          <KeyValueRow label="Puan sıralaması" value="Eşit puanlar aynı sırayı paylaşır" />
        </Card>

        <SectionTitle title="Uygulama Bilgileri" />
        <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
          <KeyValueRow label="Uygulama Sürümü" value={Constants.expoConfig?.version ?? '1.0.0'} />
          <KeyValueRow label="Paket Adı (Android)" value={Constants.expoConfig?.android?.package ?? '—'} />
          <KeyValueRow label="Paket Adı (iOS)" value={Constants.expoConfig?.ios?.bundleIdentifier ?? '—'} />
          <KeyValueRow label="Platform" value="React Native · Expo · Android ve iOS" />
          <KeyValueRow label="Veri Tabanı" value="Supabase PostgreSQL · RLS etkin" />
        </Card>

        <Notice
          tone="info"
          icon="lock-closed-outline"
          title="Kurallar neden değiştirilemez?"
          message="Puanlama, kadro büyüklüğü ve kadro son tarihi ürünün resmi kurallarıdır. Bu değerler veritabanı fonksiyonları ve puanlama motoru tarafından doğrulanır; yönetici panelinden değiştirilemez. Kural değişikliği ancak yeni bir sürüm ve veritabanı migration’ı ile yapılabilir."
        />

        <Text style={[type.small, { textAlign: 'center', marginTop: spacing.md, color: colors.dim, lineHeight: 18 }]}>
          Son ayar güncellemesi: {settings?.updated_at ? new Date(settings.updated_at).toLocaleString('tr-TR') : '—'}
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
});
