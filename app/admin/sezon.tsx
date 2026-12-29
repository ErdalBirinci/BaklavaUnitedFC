import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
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
  Screen,
  SheetModal,
  StackHeader,
  ToggleRow,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { addDaysToIsoDate, formatTrDateInput, parseTrDateInput } from '@/lib/dates';
import { formatDateOnlyTR, formatShortDateTimeTR } from '@/lib/format';
import { colors, spacing, type } from '@/lib/theme';
import type { Season } from '@/lib/types';

interface SeasonsData {
  seasons: Season[];
  matches: Array<{ id: string; season_id: string; status: string }>;
}

async function loadSeasons(): Promise<SeasonsData> {
  const [seasonsRes, matchesRes] = await Promise.all([
    supabase.from('seasons').select('*').order('starts_on', { ascending: false }),
    supabase.from('matches').select('id, season_id, status'),
  ]);
  if (seasonsRes.error) throw seasonsRes.error;
  if (matchesRes.error) throw matchesRes.error;
  return {
    seasons: (seasonsRes.data ?? []) as Season[],
    matches: (matchesRes.data ?? []) as Array<{ id: string; season_id: string; status: string }>,
  };
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function AdminSeasonsScreen() {
  const { data, loading, error, refreshing, refresh, stale } = useQuery<SeasonsData>('admin-seasons', loadSeasons);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Season | null>(null);
  const [name, setName] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [setActive, setSetActive] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const statsBySeason = useMemo(() => {
    const map: Record<string, { total: number; completed: number; open: number }> = {};
    for (const match of data?.matches ?? []) {
      const entry = map[match.season_id] ?? { total: 0, completed: 0, open: 0 };
      entry.total += 1;
      if (match.status === 'completed') entry.completed += 1;
      if (['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval'].includes(match.status)) entry.open += 1;
      map[match.season_id] = entry;
    }
    return map;
  }, [data?.matches]);

  const openCreate = () => {
    const startIso = todayIso();
    setEditing(null);
    setName('');
    setStartsOn(formatTrDateInput(startIso));
    setEndsOn(formatTrDateInput(addDaysToIsoDate(startIso, 365)));
    setSetActive(!(data?.seasons ?? []).some((season) => season.is_active));
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (season: Season) => {
    setEditing(season);
    setName(season.name);
    setStartsOn(formatTrDateInput(season.starts_on));
    setEndsOn(formatTrDateInput(season.ends_on));
    setSetActive(false);
    setFormError(null);
    setModalOpen(true);
  };

  const submit = async () => {
    setFormError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setFormError('Sezon adı 2 ile 80 karakter arasında olmalıdır.');
      return;
    }
    const startIso = parseTrDateInput(startsOn);
    const endIso = parseTrDateInput(endsOn);
    if (!startIso) {
      setFormError('Başlangıç tarihini GG.AA.YYYY biçiminde girin.');
      return;
    }
    if (!endIso) {
      setFormError('Bitiş tarihini GG.AA.YYYY biçiminde girin.');
      return;
    }
    if (endIso < startIso) {
      setFormError('Bitiş tarihi başlangıç tarihinden önce olamaz.');
      return;
    }
    setFormBusy(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_upsert_season', {
        p_season_id: editing?.id ?? null,
        p_name: trimmed,
        p_starts_on: startIso,
        p_ends_on: endIso,
        p_set_active: editing ? false : setActive,
      });
      if (rpcError) throw rpcError;
      setModalOpen(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await refresh();
      if (editing && setActive) {
        // Not used for edit; kept for safety.
      }
      Alert.alert('Kaydedildi', editing ? 'Sezon bilgileri güncellendi.' : 'Yeni sezon oluşturuldu ve puanlama kuralı otomatik eklendi.');
    } catch (err) {
      setFormError(getErrorMessage(err, 'Sezon kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setFormBusy(false);
    }
  };

  const activate = (season: Season) => {
    Alert.alert(
      'Aktif Sezonu Değiştir',
      `“${season.name}” sezonu aktif sezon yapılsın mı? Ana sayfa, puan durumu ve kadro ekranları bu sezonun verilerini gösterir. Diğer sezonların kayıtları korunur.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Aktif Sezon Yap',
          onPress: async () => {
            setBusyId(season.id);
            try {
              const { error: rpcError } = await supabase.rpc('admin_set_active_season', { p_season_id: season.id });
              if (rpcError) throw rpcError;
              await refresh();
              Alert.alert('Aktif Sezon Güncellendi', `“${season.name}” artık aktif sezon.`);
            } catch (err) {
              Alert.alert('Aktif Sezon Değiştirilemedi', getErrorMessage(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const header = <StackHeader title="Sezon Yönetimi" subtitle="Sezonlar ve aktif sezon" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Sezonlar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Sezonlar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  const hasActive = data.seasons.some((season) => season.is_active);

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

        {!hasActive ? (
          <Notice tone="warning" icon="alert-circle-outline" title="Aktif sezon yok" message="Ligin çalışması için bir sezonu aktif sezon olarak seçin. Yeni sezon oluşturduğunuzda ilk sezon otomatik aktif olur." />
        ) : (
          <Notice
            tone="info"
            icon="flag-outline"
            message="Aktif sezon; ana sayfayı, puan durumunu, ödülleri ve yeni maç oluşturmayı etkiler. Sezon oluşturulduğunda resmi puanlama kuralı (galibiyet +4, gol +3, asist +2, kaptan 1,5x) otomatik eklenir. Geçmiş sezonlar silinmez."
          />
        )}

        <Button title="Yeni Sezon Oluştur" icon="add-circle-outline" onPress={openCreate} style={{ marginBottom: spacing.sm }} />

        {data.seasons.length === 0 ? (
          <EmptyState icon="flag-outline" title="Henüz sezon yok" message="İlk sezonu oluşturmak için “Yeni Sezon Oluştur” düğmesine dokun." />
        ) : (
          data.seasons.map((season) => {
            const stats = statsBySeason[season.id] ?? { total: 0, completed: 0, open: 0 };
            const busy = busyId === season.id;
            return (
              <Card key={season.id} style={[styles.seasonCard, season.is_active && { borderColor: 'rgba(57,216,120,0.5)' }]} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1, marginRight: spacing.xs }}>
                    <Text style={type.h3} numberOfLines={2}>{season.name}</Text>
                    <Text style={[type.small, { marginTop: 3 }]}>{formatDateOnlyTR(season.starts_on)} - {formatDateOnlyTR(season.ends_on)}</Text>
                  </View>
                  {season.is_active ? <Badge label="Aktif Sezon" tone="green" /> : <Badge label="Pasif" tone="muted" />}
                </View>
                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <Ionicons name="football-outline" size={13} color={colors.gold} />
                    <Text style={[type.small, { marginLeft: 4 }]}>{stats.total} maç</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Ionicons name="checkmark-circle-outline" size={13} color={colors.green} />
                    <Text style={[type.small, { marginLeft: 4 }]}>{stats.completed} tamamlanan</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Ionicons name="hourglass-outline" size={13} color={colors.warning} />
                    <Text style={[type.small, { marginLeft: 4 }]}>{stats.open} açık</Text>
                  </View>
                </View>
                {season.created_at ? <Text style={[type.small, { marginTop: 4, color: colors.dim }]}>Oluşturma: {formatShortDateTimeTR(season.created_at)}</Text> : null}
                <View style={styles.actions}>
                  <Button title="Düzenle" icon="create-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => openEdit(season)} />
                  {!season.is_active ? (
                    <Button title="Aktif Sezon Yap" icon="checkmark-circle-outline" variant="goldOutline" size="sm" fullWidth={false} onPress={() => activate(season)} loading={busy} disabled={busyId !== null} />
                  ) : (
                    <Badge label="Şu anda aktif" tone="green" size="sm" />
                  )}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      <SheetModal
        visible={modalOpen}
        title={editing ? 'Sezonu Düzenle' : 'Yeni Sezon Oluştur'}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button title={editing ? 'Değişiklikleri Kaydet' : 'Sezonu Oluştur'} icon="save-outline" onPress={submit} loading={formBusy} disabled={formBusy} />
            <Button title="Vazgeç" variant="ghost" onPress={() => setModalOpen(false)} disabled={formBusy} style={{ marginTop: spacing.xs }} />
          </>
        }
      >
        {formError ? <Notice tone="danger" icon="alert-circle-outline" message={formError} /> : null}
        <Input label="Sezon Adı" value={name} onChangeText={setName} placeholder="Örn. 2026-2027 Sezonu" icon="flag-outline" maxLength={80} />
        <Input label="Başlangıç Tarihi (GG.AA.YYYY)" value={startsOn} onChangeText={setStartsOn} placeholder="GG.AA.YYYY" keyboardType="numbers-and-punctuation" icon="calendar-outline" maxLength={10} />
        <Input label="Bitiş Tarihi (GG.AA.YYYY)" value={endsOn} onChangeText={setEndsOn} placeholder="GG.AA.YYYY" keyboardType="numbers-and-punctuation" icon="calendar-outline" maxLength={10} />
        {!editing ? (
          <ToggleRow
            label="Bu sezonu aktif sezon yap"
            description="İlk sezon her durumda aktif olur. Aktif sezon ana sayfa ve puan durumunu belirler."
            value={setActive}
            onValueChange={setSetActive}
          />
        ) : (
          <Text style={[type.small, { marginTop: spacing.xs }]}>Aktif sezonu değiştirmek için sezon kartındaki “Aktif Sezon Yap” düğmesini kullan. Geçmiş sezonların maç ve puan kayıtları korunur.</Text>
        )}
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  seasonCard: { marginBottom: spacing.sm },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  metaItem: { flexDirection: 'row', alignItems: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
});
