import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  SectionTitle,
  StackHeader,
  type IconName,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { PlayerSeasonStat, PlayerSelectionStat, Position, Season } from '@/lib/types';
import { POSITION_LABELS, formatPoints, positionLabel, trLower } from '@/lib/format';

interface PlayersData {
  season: Season | null;
  stats: PlayerSeasonStat[];
  selections: PlayerSelectionStat[];
}

async function loadPlayersData(): Promise<PlayersData> {
  const seasonResult = await supabase.from('seasons').select('*').eq('is_active', true).limit(1).maybeSingle();
  if (seasonResult.error) throw seasonResult.error;
  const season = (seasonResult.data as Season | null) ?? null;
  if (!season) return { season: null, stats: [], selections: [] };
  const [statsResult, selectionsResult] = await Promise.all([
    supabase.from('v_player_season_stats').select('*').eq('season_id', season.id),
    supabase.from('v_player_selection_stats').select('*').eq('season_id', season.id),
  ]);
  if (statsResult.error) throw statsResult.error;
  if (selectionsResult.error) throw selectionsResult.error;
  return {
    season,
    stats: (statsResult.data ?? []) as PlayerSeasonStat[],
    selections: (selectionsResult.data ?? []) as PlayerSelectionStat[],
  };
}

interface LeaderEntry {
  playerId: string;
  name: string;
  value: string;
  sub?: string;
  photoUrl?: string | null;
  jersey?: number | null;
}

function LeaderCard({
  title,
  icon,
  tone,
  entries,
  emptyMessage,
  onOpen,
}: {
  title: string;
  icon: IconName;
  tone: 'gold' | 'green' | 'info';
  entries: LeaderEntry[];
  emptyMessage: string;
  onOpen: (playerId: string) => void;
}) {
  const toneColor = tone === 'gold' ? colors.gold : tone === 'green' ? colors.green : colors.info;
  const toneBg = tone === 'gold' ? colors.goldBg : tone === 'green' ? colors.greenBg : colors.infoBg;
  return (
    <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
        <View style={[styles.leaderIcon, { backgroundColor: toneBg, borderColor: toneColor }]}>
          <Ionicons name={icon} size={17} color={toneColor} />
        </View>
        <Text style={[type.h3, { marginLeft: spacing.xs, flex: 1 }]}>{title}</Text>
      </View>
      {entries.length === 0 ? (
        <Text style={[type.small, { paddingVertical: spacing.xs }]}>{emptyMessage}</Text>
      ) : (
        entries.map((entry, index) => (
          <Pressable key={entry.playerId} onPress={() => onOpen(entry.playerId)} accessibilityRole="button" accessibilityLabel={`${entry.name} profili`} style={[styles.leaderRow, index < entries.length - 1 && styles.leaderRowBorder]}>
            <Text style={[styles.leaderRank, { color: index === 0 ? toneColor : colors.muted }]}>{index + 1}</Text>
            <PlayerAvatar name={entry.name} photoUrl={entry.photoUrl} jersey={entry.jersey} size={32} />
            <View style={{ flex: 1, marginLeft: spacing.xs, marginRight: spacing.xs }}>
              <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{entry.name}</Text>
              {entry.sub ? <Text style={type.small} numberOfLines={1}>{entry.sub}</Text> : null}
            </View>
            <View style={{ alignItems: 'flex-end', marginRight: spacing.xs }}>
              <Text style={[type.h3, { color: toneColor }]}>{entry.value}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.dim} />
          </Pressable>
        ))
      )}
    </Card>
  );
}

export default function PlayersScreen() {
  const router = useRouter();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<PlayersData>('players', loadPlayersData);
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<Position | 'ALL'>('ALL');

  const statsSorted = useMemo(
    () => [...(data?.stats ?? [])].sort((a, b) => Number(b.fantasy_points) - Number(a.fantasy_points) || b.goals - a.goals || a.full_name.localeCompare(b.full_name, 'tr')),
    [data?.stats],
  );

  const selectionByPlayer = useMemo(() => {
    const map: Record<string, PlayerSelectionStat> = {};
    for (const row of data?.selections ?? []) map[row.player_id] = row;
    return map;
  }, [data?.selections]);

  const goalKings = useMemo(
    () =>
      [...(data?.stats ?? [])]
        .filter((row) => row.goals > 0)
        .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.full_name.localeCompare(b.full_name, 'tr'))
        .slice(0, 3),
    [data?.stats],
  );
  const assistKings = useMemo(
    () =>
      [...(data?.stats ?? [])]
        .filter((row) => row.assists > 0)
        .sort((a, b) => b.assists - a.assists || b.goals - a.goals || a.full_name.localeCompare(b.full_name, 'tr'))
        .slice(0, 3),
    [data?.stats],
  );
  const mostSelected = useMemo(
    () =>
      [...(data?.selections ?? [])]
        .filter((row) => row.selections > 0)
        .sort((a, b) => b.selections - a.selections || b.captain_selections - a.captain_selections)
        .slice(0, 3),
    [data?.selections],
  );
  const mostCaptained = useMemo(
    () =>
      [...(data?.selections ?? [])]
        .filter((row) => row.captain_selections > 0)
        .sort((a, b) => b.captain_selections - a.captain_selections || b.selections - a.selections)
        .slice(0, 3),
    [data?.selections],
  );
  const bestAverage = useMemo(
    () =>
      [...(data?.stats ?? [])]
        .filter((row) => row.matches_played > 0)
        .sort((a, b) => Number(b.avg_fantasy_points) - Number(a.avg_fantasy_points) || b.matches_played - a.matches_played)
        .slice(0, 3),
    [data?.stats],
  );
  const mostStable = useMemo(
    () =>
      [...(data?.stats ?? [])]
        .filter((row) => row.matches_played >= 2)
        .sort((a, b) => Number(b.stability_score) - Number(a.stability_score) || Number(a.stddev_points) - Number(b.stddev_points))
        .slice(0, 3),
    [data?.stats],
  );

  const filteredStats = useMemo(() => {
    const needle = trLower(search.trim());
    return statsSorted.filter((row) => {
      if (positionFilter !== 'ALL' && row.position !== positionFilter) return false;
      if (!needle) return true;
      return trLower(`${row.full_name} ${row.short_name ?? ''} ${row.jersey_number ?? ''}`).includes(needle);
    });
  }, [statsSorted, search, positionFilter]);

  const openPlayer = (playerId: string) => router.push({ pathname: '/oyuncular/[id]', params: { id: playerId } });

  return (
    <Screen>
      <StackHeader title="Oyuncu İstatistikleri" subtitle={data?.season?.name ?? 'Sezon analitiği'} />
      {!data && loading ? (
        <LoadingState message="Oyuncu istatistikleri yükleniyor..." />
      ) : !data ? (
        <ErrorState message={error ?? 'Oyuncu istatistikleri yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
        >
          {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

          <Text style={[type.small, { marginBottom: spacing.sm, lineHeight: 18 }]}>
            Tüm analizler onaylanmış maçların resmi kayıtlarından hesaplanır. Oyuncu fantasy puanı, kaptan çarpanı olmadan temel puan toplamıdır.
          </Text>

          <LeaderCard
            title="Gol Krallığı"
            icon="football-outline"
            tone="green"
            emptyMessage="Henüz gol kaydı yok. İlk maç onaylandığında gol krallığı burada oluşacak."
            entries={goalKings.map((row) => ({ playerId: row.player_id, name: row.full_name, value: `${row.goals} gol`, sub: `${row.matches_played} maç · ${positionLabel(row.position)}`, photoUrl: row.photo_url, jersey: row.jersey_number }))}
            onOpen={openPlayer}
          />
          <LeaderCard
            title="Asist Krallığı"
            icon="git-network-outline"
            tone="info"
            emptyMessage="Henüz asist kaydı yok. İlk maç onaylandığında asist krallığı burada oluşacak."
            entries={assistKings.map((row) => ({ playerId: row.player_id, name: row.full_name, value: `${row.assists} asist`, sub: `${row.matches_played} maç · ${positionLabel(row.position)}`, photoUrl: row.photo_url, jersey: row.jersey_number }))}
            onOpen={openPlayer}
          />
          <LeaderCard
            title="En Çok Seçilen Oyuncular"
            icon="people-outline"
            tone="gold"
            emptyMessage="Kadrolar kilitlendiğinde en çok seçilen oyuncular burada listelenecek."
            entries={mostSelected.map((row) => ({ playerId: row.player_id, name: row.full_name, value: `${row.selections} kez`, sub: `${row.captain_selections} kez kaptan`, photoUrl: row.photo_url, jersey: row.jersey_number }))}
            onOpen={openPlayer}
          />
          <LeaderCard
            title="En Çok Kaptan Seçilen Oyuncular"
            icon="star-outline"
            tone="gold"
            emptyMessage="Henüz kaptan seçimi verisi yok."
            entries={mostCaptained.map((row) => ({ playerId: row.player_id, name: row.full_name, value: `${row.captain_selections} kez`, sub: `${row.selections} kadroda seçildi`, photoUrl: row.photo_url, jersey: row.jersey_number }))}
            onOpen={openPlayer}
          />
          <LeaderCard
            title="En Yüksek Ortalama Fantasy Puanı"
            icon="trending-up-outline"
            tone="green"
            emptyMessage="Ortalama için en az bir maç oynanması gerekir."
            entries={bestAverage.map((row) => ({ playerId: row.player_id, name: row.full_name, value: formatPoints(row.avg_fantasy_points), sub: `${row.matches_played} maç · ort. puan`, photoUrl: row.photo_url, jersey: row.jersey_number }))}
            onOpen={openPlayer}
          />
          <LeaderCard
            title="En İstikrarlı Oyuncular"
            icon="shield-checkmark-outline"
            tone="info"
            emptyMessage="İstikrar analizi için en az 2 maç oynayan oyuncu gerekir."
            entries={mostStable.map((row) => ({ playerId: row.player_id, name: row.full_name, value: `%${formatPoints(row.stability_score)}`, sub: `${row.matches_played} maç · standart sapma ${formatPoints(row.stddev_points)}`, photoUrl: row.photo_url, jersey: row.jersey_number }))}
            onOpen={openPlayer}
          />
          <Text style={[type.small, { marginBottom: spacing.md, lineHeight: 18 }]}>
            İstikrar puanı, oyuncunun maç başına temel fantasy puanının standart sapmasından hesaplanır: 100 / (1 + standart sapma). Yüksek puan daha tutarlı performansı gösterir.
          </Text>

          <SectionTitle title="Tüm Oyuncular" subtitle={`${filteredStats.length} futbolcu · ${data.season?.name ?? 'Aktif sezon'}`} />
          <Input value={search} onChangeText={setSearch} placeholder="Oyuncu ara..." icon="search-outline" autoCapitalize="none" />
          <View style={styles.filterRow}>
            <Chip label="Tümü" selected={positionFilter === 'ALL'} onPress={() => setPositionFilter('ALL')} />
            {(Object.keys(POSITION_LABELS) as Position[]).map((position) => (
              <Chip key={position} label={POSITION_LABELS[position]} selected={positionFilter === position} onPress={() => setPositionFilter(position)} />
            ))}
          </View>

          {filteredStats.length === 0 ? (
            <EmptyState icon="search-outline" title="Oyuncu bulunamadı" message="Arama kelimesini veya mevki filtresini değiştirerek tekrar dene." />
          ) : (
            filteredStats.map((row) => (
              <Card key={row.player_id} onPress={() => openPlayer(row.player_id)} accessibilityLabel={`${row.full_name} profilini aç`} style={{ marginBottom: spacing.xs }} padding={12}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <PlayerAvatar name={row.full_name} photoUrl={row.photo_url} jersey={row.jersey_number} size={46} />
                  <View style={{ flex: 1, marginLeft: spacing.sm }}>
                    <Text style={[type.h3, { fontSize: 14.5 }]} numberOfLines={1}>{row.full_name}</Text>
                    <Text style={type.small}>
                      {row.jersey_number ? `#${row.jersey_number} · ` : ''}{positionLabel(row.position)} · {row.matches_played} maç
                    </Text>
                    <Text style={type.small}>{row.goals} gol · {row.assists} asist · {selectionByPlayer[row.player_id]?.selections ?? 0} kez seçildi</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[type.statistic, { fontSize: 22, lineHeight: 26, color: row.fantasy_points > 0 ? colors.gold : colors.muted }]}>{formatPoints(row.fantasy_points)}</Text>
                    <Text style={type.small}>puan</Text>
                  </View>
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  leaderIcon: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  leaderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7 },
  leaderRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  leaderRank: { width: 20, fontFamily: font.displayBold, fontSize: 17, textAlign: 'center', marginRight: 4 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.sm },
});
