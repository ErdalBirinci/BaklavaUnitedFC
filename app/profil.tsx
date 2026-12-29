import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import Constants from 'expo-constants';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Input,
  KeyValueRow,
  LoadingState,
  Notice,
  PlayerAvatar,
  Screen,
  SectionTitle,
  StackHeader,
} from '@/components/ui';
import { AccountDeletionCard } from '@/components/AccountDeletionCard';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { deactivateCurrentPushToken, enablePushNotifications, getNotificationPermissionStatus, type PushPermissionStatus } from '@/lib/push';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Player, PlayerSeasonStat, Season } from '@/lib/types';
import { formatPoints, positionLabel, roleLabel } from '@/lib/format';
import { validateFullName } from '@/lib/validation';

interface ProfileExtraData {
  linkedPlayer: Player | null;
  stats: PlayerSeasonStat | null;
  season: Season | null;
}

async function loadProfileExtra(playerId: string | null): Promise<ProfileExtraData> {
  const seasonResult = await supabase.from('seasons').select('*').eq('is_active', true).limit(1).maybeSingle();
  if (seasonResult.error) throw seasonResult.error;
  const season = (seasonResult.data as Season | null) ?? null;
  if (!playerId) return { linkedPlayer: null, stats: null, season };

  const playerResult = await supabase.from('players').select('*').eq('id', playerId).maybeSingle();
  if (playerResult.error) throw playerResult.error;
  let stats: PlayerSeasonStat | null = null;
  if (season) {
    const statsResult = await supabase.from('v_player_season_stats').select('*').eq('player_id', playerId).eq('season_id', season.id).maybeSingle();
    if (statsResult.error) throw statsResult.error;
    stats = (statsResult.data as PlayerSeasonStat | null) ?? null;
  }
  return { linkedPlayer: (playerResult.data as Player | null) ?? null, stats, season };
}

const PERMISSION_LABELS: Record<PushPermissionStatus, { label: string; tone: 'green' | 'warning' | 'danger' | 'muted' }> = {
  granted: { label: 'Açık', tone: 'green' },
  undetermined: { label: 'İzin Bekliyor', tone: 'warning' },
  denied: { label: 'Kapalı', tone: 'danger' },
  unavailable: { label: 'Kullanılamıyor', tone: 'muted' },
};

export default function ProfileScreen() {
  const router = useRouter();
  const { profile, refreshProfile, signOut } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.full_name ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile?.avatar_url ?? null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [permission, setPermission] = useState<PushPermissionStatus>('undetermined');
  const [pushBusy, setPushBusy] = useState(false);
  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [deactivating, setDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const { data: extra, loading: extraLoading, refreshing, refresh, error: extraError } = useQuery<ProfileExtraData>(
    profile?.id ? `profile-extra:${profile.id}` : null,
    async () => loadProfileExtra(profile?.player_id ?? null),
    { enabled: Boolean(profile?.id) },
  );

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.full_name ?? '');
    setAvatarUrl(profile.avatar_url ?? null);
  }, [profile?.full_name, profile?.avatar_url, profile?.id]);

  useEffect(() => {
    getNotificationPermissionStatus().then(setPermission).catch(() => setPermission('unavailable'));
  }, []);

  if (!profile) {
    return (
      <Screen>
        <StackHeader title="Profilim" fallback="/(tabs)/daha-fazla" />
        <LoadingState message="Profil yükleniyor..." />
      </Screen>
    );
  }

  const hasChanges = displayName.trim() !== (profile.full_name ?? '') || (avatarUrl ?? null) !== (profile.avatar_url ?? null);

  const pickAndUploadAvatar = async () => {
    setUploading(true);
    try {
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert('Fotoğraf İzni Gerekli', 'Profil fotoğrafı seçebilmek için fotoğraf galerisine erişim izni vermelisin.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.65,
        base64: true,
      });
      if (result.canceled || result.assets.length === 0) return;
      const asset = result.assets[0];
      if (!asset.base64) throw new Error('Fotoğraf okunamadı. Lütfen başka bir fotoğraf seçin.');
      if (asset.fileSize && asset.fileSize > 4 * 1024 * 1024) {
        Alert.alert('Fotoğraf Çok Büyük', 'Lütfen 4 MB’dan küçük bir fotoğraf seçin.');
        return;
      }
      const binary = atob(asset.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const contentType = asset.mimeType?.startsWith('image/') ? asset.mimeType : 'image/jpeg';
      const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
      const path = `${profile.id}/avatar-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, bytes.buffer as ArrayBuffer, {
        contentType,
        upsert: true,
      });
      if (uploadError) throw uploadError;
      const { data: publicData } = supabase.storage.from('avatars').getPublicUrl(path);
      if (!publicData?.publicUrl) throw new Error('Profil fotoğrafı bağlantısı oluşturulamadı.');
      setAvatarUrl(publicData.publicUrl);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      Alert.alert('Fotoğraf Yüklendi', 'Yeni fotoğrafını kaydetmek için “Profili Kaydet” düğmesine dokun.');
    } catch (error) {
      Alert.alert('Fotoğraf Yüklenemedi', getErrorMessage(error, 'Profil fotoğrafı yüklenemedi. Lütfen tekrar deneyin.'));
    } finally {
      setUploading(false);
    }
  };

  const saveProfile = async () => {
    const nameErrorValue = validateFullName(displayName);
    if (nameErrorValue) {
      setNameError(nameErrorValue);
      return;
    }
    setNameError(null);
    setSavingProfile(true);
    try {
      const { error } = await supabase.rpc('update_my_profile', {
        p_full_name: displayName.trim(),
        p_avatar_url: avatarUrl ?? '',
      });
      if (error) throw error;
      await refreshProfile();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      Alert.alert('Profil Güncellendi', 'Profil bilgilerin kaydedildi.');
    } catch (error) {
      Alert.alert('Kaydedilemedi', getErrorMessage(error, 'Profil bilgileri güncellenemedi. Lütfen tekrar deneyin.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const requestPush = async () => {
    setPushBusy(true);
    const result = await enablePushNotifications();
    await getNotificationPermissionStatus().then(setPermission).catch(() => undefined);
    setPushBusy(false);
    Alert.alert(result.ok ? 'Push Bildirimleri' : 'Bildirim İzni', result.message);
  };

  const confirmDeactivate = () => {
    setDeactivateError(null);
    if (!deactivatePassword) {
      setDeactivateError('Hesabını devre dışı bırakmak için şifreni gir.');
      return;
    }
    Alert.alert(
      'Hesabı Devre Dışı Bırak',
      'Hesabını devre dışı bırakmak istediğine emin misin? Lige erişimin kapanır ve yönetici seni yeniden etkinleştirene kadar puan durumunda görünmezsin. Geçmiş kadroların ve puanların korunur.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Devre Dışı Bırak',
          style: 'destructive',
          onPress: async () => {
            setDeactivating(true);
            try {
              const { error } = await supabase.rpc('deactivate_my_account', { p_password: deactivatePassword });
              if (error) throw error;
              await deactivateCurrentPushToken();
              await signOut();
            } catch (error) {
              setDeactivateError(getErrorMessage(error, 'Hesap devre dışı bırakılamadı. Lütfen tekrar deneyin.'));
            } finally {
              setDeactivating(false);
            }
          },
        },
      ],
    );
  };

  const confirmSignOut = () => {
    Alert.alert('Çıkış Yap', 'Hesabından çıkmak istediğine emin misin?', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Çıkış Yap',
        style: 'destructive',
        onPress: async () => {
          setSigningOut(true);
          await deactivateCurrentPushToken();
          await signOut();
          setSigningOut(false);
        },
      },
    ]);
  };

  const permissionMeta = PERMISSION_LABELS[permission];
  const linked = extra?.linkedPlayer ?? null;
  const stats = extra?.stats ?? null;

  return (
    <Screen>
      <StackHeader title="Profilim" subtitle="Hesabın ve kişisel bilgilerin" fallback="/(tabs)/daha-fazla" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { refresh().catch(() => undefined); refreshProfile().catch(() => undefined); }} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {extraError ? <Notice tone="warning" icon="cloud-offline-outline" message={`${extraError} Bazı profil bilgileri geçici olarak gösterilemiyor.`} /> : null}

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ alignItems: 'center' }}>
            <Avatar name={displayName || profile.full_name} uri={avatarUrl} size={92} highlight />
            <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button
                title={uploading ? 'Yükleniyor...' : avatarUrl ? 'Fotoğrafı Değiştir' : 'Fotoğraf Seç'}
                icon="image-outline"
                variant="goldOutline"
                size="sm"
                fullWidth={false}
                onPress={pickAndUploadAvatar}
                loading={uploading}
              />
              {avatarUrl ? (
                <Button
                  title="Fotoğrafı Kaldır"
                  icon="trash-outline"
                  variant="danger"
                  size="sm"
                  fullWidth={false}
                  onPress={() => {
                    setAvatarUrl(null);
                    Alert.alert('Fotoğraf Kaldırılacak', 'Değişikliği tamamlamak için “Profili Kaydet” düğmesine dokun.');
                  }}
                  disabled={uploading}
                />
              ) : null}
            </View>
            <View style={{ width: '100%', marginTop: spacing.md }}>
              <Input
                label="Görünen Ad Soyad"
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Ad Soyad"
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                icon="person-outline"
                error={nameError}
                helper="Sıralamalarda, kadro ekranlarında ve bildirimlerde bu ad görünür."
                maxLength={60}
              />
              <Button
                title="Profili Kaydet"
                icon="save-outline"
                onPress={saveProfile}
                loading={savingProfile}
                disabled={!hasChanges || savingProfile}
              />
            </View>
          </View>
        </Card>

        <SectionTitle title="Eşleştiğin Futbolcu" subtitle="Her hesap bir gerçek futbolcu profiliyle eşleşir." />
        <Card
          style={{ marginBottom: spacing.md }}
          onPress={linked ? () => router.push({ pathname: '/oyuncular/[id]', params: { id: linked.id } }) : undefined}
          accessibilityLabel={linked ? `${linked.full_name} oyuncu profilini aç` : undefined}
        >
          {extraLoading && !extra ? (
            <View style={{ paddingVertical: spacing.md, alignItems: 'center' }}><LoadingState message="Futbolcu profili yükleniyor..." /></View>
          ) : linked ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <PlayerAvatar name={linked.full_name} photoUrl={linked.photo_url} jersey={linked.jersey_number} size={54} />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={type.h3}>{linked.full_name}</Text>
                <Text style={type.small}>{linked.jersey_number ? `#${linked.jersey_number} · ` : ''}{positionLabel(linked.position)}</Text>
                {stats ? <Text style={type.small}>{stats.goals} gol · {stats.assists} asist · {formatPoints(stats.fantasy_points)} fantasy puanı</Text> : null}
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.gold} />
            </View>
          ) : (
            <Text style={type.bodyMuted}>Eşleştiğin futbolcu profili bulunamadı. Lütfen lig yöneticisiyle iletişime geç.</Text>
          )}
        </Card>

        <SectionTitle title="Bildirimler" subtitle="Kadro kilidi, sonuçlar ve hatırlatmalar için bildirim al." />
        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={styles.iconWrap}><Ionicons name="notifications-outline" size={20} color={colors.gold} /></View>
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={type.h3}>Push Bildirimleri</Text>
              <Text style={type.small}>İzin yalnızca sen istediğinde istenir. İstediğin zaman cihaz ayarlarından kapatabilirsin.</Text>
            </View>
            <Badge label={permissionMeta.label} tone={permissionMeta.tone} />
          </View>
          <Button
            title={permission === 'granted' ? 'Bildirimleri Yenile' : 'Bildirimlere İzin Ver'}
            icon="notifications-circle-outline"
            variant="secondary"
            onPress={requestPush}
            loading={pushBusy}
            disabled={permission === 'unavailable' || pushBusy}
            style={{ marginTop: spacing.sm }}
          />
          {permission === 'denied' ? (
            <Text style={[type.small, { marginTop: spacing.xs }]}>
              Bildirim izni cihaz ayarlarında kapatılmış. Açmak için telefon ayarlarından Baklava United FC bildirimlerine izin ver.
            </Text>
          ) : null}
        </Card>

        <SectionTitle title="Hesap Bilgileri" />
        <Card style={{ marginBottom: spacing.md }}>
          <KeyValueRow label="E-posta" value={profile.email} />
          <KeyValueRow label="Rol" value={roleLabel(profile.role)} />
          <KeyValueRow label="Lig" value="Baklava United FC" />
          <KeyValueRow label="Uygulama Sürümü" value={Constants.expoConfig?.version ?? '1.0.0'} />
        </Card>

        <Button title="Yardım ve Kurallar" icon="help-buoy-outline" variant="secondary" onPress={() => router.push('/yardim')} />
        <Button title={signingOut ? 'Çıkış yapılıyor...' : 'Çıkış Yap'} icon="log-out-outline" variant="goldOutline" onPress={confirmSignOut} loading={signingOut} style={{ marginTop: spacing.xs }} />

        <SectionTitle title="Hesabı Devre Dışı Bırak" subtitle="Bu işlem lig erişimini kapatır; geçmiş kayıtlar korunur." style={{ marginTop: spacing.xl }} />
        <Card style={{ borderColor: 'rgba(255,111,111,0.3)' }}>
          {deactivateError ? <Notice tone="danger" icon="alert-circle-outline" message={deactivateError} /> : null}
          <Text style={[type.bodyMuted, { marginBottom: spacing.sm }]}>
            Devre dışı bırakılan hesaplar lig verilerine erişemez, sıralamalarda görünmez ve yeni kadro oluşturamaz. Hesabını yeniden açmak için lig yöneticisiyle iletişime geçmen gerekir.
          </Text>
          <Input
            label="Şifreni Doğrula"
            value={deactivatePassword}
            onChangeText={setDeactivatePassword}
            placeholder="Mevcut şifren"
            secure
            autoComplete="current-password"
            textContentType="password"
            icon="lock-closed-outline"
          />
          <Button title="Hesabımı Devre Dışı Bırak" icon="person-remove-outline" variant="danger" onPress={confirmDeactivate} loading={deactivating} disabled={deactivating} />
        </Card>

        <AccountDeletionCard />

        <Text style={[type.small, { textAlign: 'center', marginTop: spacing.lg, color: colors.dim }]}>
          Baklava United FC · Bir Takım. Yedi Seçim. Tek Şampiyon.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
