import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import * as Haptics from 'expo-haptics';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  LoadingState,
  Notice,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  SelectField,
  SheetModal,
  StackHeader,
  ToggleRow,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { colors, spacing, type } from '@/lib/theme';
import type { Player, PlayerSeasonStat, Position, Season } from '@/lib/types';
import { formatPoints, positionLabel } from '@/lib/format';

interface PlayersAdminData {
  players: Player[];
  stats: PlayerSeasonStat[];
  season: Season | null;
}

async function loadPlayersAdmin(): Promise<PlayersAdminData> {
  const seasonRes = await supabase.from('seasons').select('*').eq('is_active', true).limit(1).maybeSingle();
  if (seasonRes.error) throw seasonRes.error;
  const season = (seasonRes.data as Season | null) ?? null;
  const [playersRes, statsRes] = await Promise.all([
    supabase.from('players').select('*').order('jersey_number', { ascending: true, nullsFirst: false }),
    season ? supabase.from('v_player_season_stats').select('*').eq('season_id', season.id) : Promise.resolve({ data: [], error: null }),
  ]);
  if (playersRes.error) throw playersRes.error;
  if (statsRes.error) throw statsRes.error;
  return {
    players: (playersRes.data ?? []) as Player[],
    stats: (statsRes.data ?? []) as PlayerSeasonStat[],
    season,
  };
}

const POSITION_OPTIONS: Array<{ label: string; value: Position; description: string }> = [
  { label: 'Kaleci', value: 'GK', description: 'Kaleci (GK)' },
  { label: 'Defans', value: 'DEF', description: 'Defans (DEF)' },
  { label: 'Orta Saha', value: 'MID', description: 'Orta saha (MID)' },
  { label: 'Forvet', value: 'FWD', description: 'Forvet (FWD)' },
];

export default function AdminPlayersScreen() {
  const { data, loading, error, refreshing, refresh, stale } = useQuery<PlayersAdminData>('admin-players', loadPlayersAdmin);
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Player | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [shortName, setShortName] = useState('');
  const [jersey, setJersey] = useState('');
  const [position, setPosition] = useState<Position>('MID');
  const [photoUrl, setPhotoUrl] = useState('');
  const [bio, setBio] = useState('');
  const [isActive, setIsActive] = useState(true);

  const statsByPlayer = useMemo(() => {
    const map: Record<string, PlayerSeasonStat> = {};
    for (const stat of data?.stats ?? []) map[stat.player_id] = stat;
    return map;
  }, [data?.stats]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('tr-TR');
    const list = data?.players ?? [];
    if (!term) return list;
    return list.filter(
      (player) =>
        player.full_name.toLocaleLowerCase('tr-TR').includes(term) ||
        (player.short_name ?? '').toLocaleLowerCase('tr-TR').includes(term) ||
        String(player.jersey_number ?? '').includes(term),
    );
  }, [data?.players, search]);

  const openCreate = () => {
    setEditing(null);
    setFullName('');
    setShortName('');
    setJersey('');
    setPosition('MID');
    setPhotoUrl('');
    setBio('');
    setIsActive(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (player: Player) => {
    setEditing(player);
    setFullName(player.full_name);
    setShortName(player.short_name ?? '');
    setJersey(player.jersey_number ? String(player.jersey_number) : '');
    setPosition(player.position);
    setPhotoUrl(player.photo_url ?? '');
    setBio(player.bio ?? '');
    setIsActive(player.is_active);
    setFormError(null);
    setFormOpen(true);
  };

  const submitForm = async () => {
    setFormError(null);
    const name = fullName.trim();
    if (name.length < 2 || name.length > 80) {
      setFormError('Oyuncu adı 2 ile 80 karakter arasında olmalıdır.');
      return;
    }
    if (shortName.trim().length > 40) {
      setFormError('Kısa ad en fazla 40 karakter olabilir.');
      return;
    }
    let jerseyNumber: number | null = null;
    if (jersey.trim()) {
      if (!/^\d{1,2}$/.test(jersey.trim())) {
        setFormError('Forma numarası 1 ile 99 arasında bir tam sayı olmalıdır.');
        return;
      }
      jerseyNumber = Number(jersey.trim());
      if (jerseyNumber < 1 || jerseyNumber > 99) {
        setFormError('Forma numarası 1 ile 99 arasında olmalıdır.');
        return;
      }
    }
    const photo = photoUrl.trim();
    if (photo && !/^https?:\/\//i.test(photo)) {
      setFormError('Fotoğraf bağlantısı http:// veya https:// ile başlamalıdır.');
      return;
    }
    if (photo.length > 500) {
      setFormError('Fotoğraf bağlantısı en fazla 500 karakter olabilir.');
      return;
    }
    if (bio.trim().length > 600) {
      setFormError('Oyuncu notu en fazla 600 karakter olabilir.');
      return;
    }
    setFormBusy(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_upsert_player', {
        p_player_id: editing?.id ?? null,
        p_full_name: name,
        p_short_name: shortName.trim() || null,
        p_jersey_number: jerseyNumber,
        p_position: position,
        p_photo_url: photo || null,
        p_bio: bio.trim() || null,
        p_is_active: isActive,
      });
      if (rpcError) throw rpcError;
      setFormOpen(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await refresh();
    } catch (err) {
      setFormError(getErrorMessage(err, 'Futbolcu kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setFormBusy(false);
    }
  };

  const toggleActive = (player: Player) => {
    const next = !player.is_active;
    Alert.alert(
      next ? 'Futbolcuyu Etkinleştir' : 'Futbolcuyu Pasife Al',
      next
        ? `${player.full_name} yeniden aktif edilsin mi? Aktif futbolcu sayısı 26'yı geçemez.`
        : `${player.full_name} pasife alınsın mı? Pasif futbolcular yeni kadrolarda seçilemez; geçmiş istatistikleri ve eski kadrolardaki kayıtları korunur.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: next ? 'Etkinleştir' : 'Pasife Al',
          style: next ? 'default' : 'destructive',
          onPress: async () => {
            setBusyId(player.id);
            try {
              const { error: rpcError } = await supabase.rpc('admin_upsert_player', {
                p_player_id: player.id,
                p_full_name: player.full_name,
                p_short_name: player.short_name,
                p_jersey_number: player.jersey_number,
                p_position: player.position,
                p_photo_url: player.photo_url,
                p_bio: player.bio,
                p_is_active: next,
              });
              if (rpcError) throw rpcError;
              await refresh();
            } catch (err) {
              Alert.alert('İşlem Tamamlanamadı', getErrorMessage(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const header = <StackHeader title="Oyuncu Yönetimi" subtitle="26 kişilik gerçek futbolcu havuzu" fallback="/admin" />;
  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Futbolcular yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Futbolcular yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  const activeCount = data.players.filter((player) => player.is_active).length;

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
          icon="shirt-outline"
          message={`Havuzda ${activeCount} aktif futbolcu var (en fazla 26). Başlangıçtaki yer tutucu isimleri gerçek futbolcu adlarıyla değiştirin. Forma numaraları benzersizdir; pasife alınan futbolcular yeni kadrolarda seçilemez.`}
        />

        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
          <Input
            containerStyle={{ flex: 1, marginBottom: 0 }}
            value={search}
            onChangeText={setSearch}
            placeholder="İsim veya forma numarası ara"
            icon="search-outline"
            autoCapitalize="none"
            returnKeyType="search"
          />
        </View>
        <Button title="Yeni Futbolcu Ekle" icon="add-circle-outline" onPress={openCreate} style={{ marginBottom: spacing.sm }} />

        <Text style={[type.small, { marginBottom: spacing.xs }]}>{filtered.length} futbolcu listeleniyor</Text>

        {filtered.map((player) => {
          const stats = statsByPlayer[player.id];
          return (
            <Card key={player.id} style={[styles.playerCard, !player.is_active && { opacity: 0.78 }]} padding={spacing.sm}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={48} />
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={type.h3} numberOfLines={1}>{player.full_name}</Text>
                  <Text style={type.small} numberOfLines={1}>
                    {player.jersey_number ? `#${player.jersey_number} · ` : ''}{positionLabel(player.position)}{player.short_name ? ` · ${player.short_name}` : ''}
                  </Text>
                  {stats ? (
                    <Text style={type.small} numberOfLines={1}>
                      {stats.matches_played} maç · {stats.goals} gol · {stats.assists} asist · {formatPoints(stats.fantasy_points)} FP
                    </Text>
                  ) : null}
                </View>
                <Badge label={player.is_active ? 'Aktif' : 'Pasif'} tone={player.is_active ? 'green' : 'danger'} size="sm" />
              </View>
              <View style={styles.actions}>
                <Button title="Düzenle" icon="create-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => openEdit(player)} />
                <Button
                  title={player.is_active ? 'Pasife Al' : 'Etkinleştir'}
                  icon={player.is_active ? 'eye-off-outline' : 'eye-outline'}
                  variant={player.is_active ? 'danger' : 'goldOutline'}
                  size="sm"
                  fullWidth={false}
                  onPress={() => toggleActive(player)}
                  loading={busyId === player.id}
                  disabled={busyId !== null}
                />
              </View>
            </Card>
          );
        })}
        {filtered.length === 0 ? (
          <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.lg }]}>Aramayla eşleşen futbolcu bulunamadı.</Text>
        ) : null}
      </ScrollView>

      <SheetModal
        visible={formOpen}
        title={editing ? 'Futbolcuyu Düzenle' : 'Yeni Futbolcu Ekle'}
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button title={editing ? 'Değişiklikleri Kaydet' : 'Futbolcuyu Ekle'} icon="save-outline" onPress={submitForm} loading={formBusy} disabled={formBusy} />
            <Button title="Vazgeç" variant="ghost" onPress={() => setFormOpen(false)} disabled={formBusy} style={{ marginTop: spacing.xs }} />
          </>
        }
      >
        {formError ? <Notice tone="danger" icon="alert-circle-outline" message={formError} /> : null}
        <Input label="Ad Soyad" value={fullName} onChangeText={setFullName} placeholder="Örn. Ahmet Yılmaz" autoCapitalize="words" icon="person-outline" maxLength={80} />
        <Input label="Kısa Ad (isteğe bağlı)" value={shortName} onChangeText={setShortName} placeholder="Örn. Ahmet" autoCapitalize="words" helper="Saha ve dar kartlarda kullanılabilir. En fazla 40 karakter." maxLength={40} />
        <Input
          label="Forma Numarası (isteğe bağlı)"
          value={jersey}
          onChangeText={(value) => setJersey(value.replace(/[^0-9]/g, ''))}
          placeholder="1 - 99"
          keyboardType="number-pad"
          icon="pricetag-outline"
          maxLength={2}
          helper="Boş bırakılabilir. Kullanılan numaralar benzersiz olmalıdır."
        />
        <SelectField label="Mevki" value={position} options={POSITION_OPTIONS} onChange={setPosition} helper="Mevki yalnızca saha görünümü içindir; kadro kurulumunda kısıtlama getirmez." />
        <Input
          label="Fotoğraf Bağlantısı (isteğe bağlı)"
          value={photoUrl}
          onChangeText={setPhotoUrl}
          placeholder="https://..."
          autoCapitalize="none"
          keyboardType="url"
          icon="image-outline"
          helper="Herkese açık bir https bağlantısı girin."
          maxLength={500}
        />
        <Input
          label="Oyuncu Notu (isteğe bağlı)"
          value={bio}
          onChangeText={setBio}
          placeholder="Kısa bir açıklama"
          multiline
          numberOfLines={3}
          maxLength={600}
          inputStyle={{ minHeight: 76, textAlignVertical: 'top' }}
        />
        <ToggleRow
          label="Futbolcu aktif"
          description="Pasif futbolcular yeni kadrolarda seçilemez; geçmiş kayıtları korunur."
          value={isActive}
          onValueChange={setIsActive}
        />
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  playerCard: { marginBottom: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
});
