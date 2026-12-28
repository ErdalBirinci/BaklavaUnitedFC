import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Badge,
  BrandHeader,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  OfflineNotice,
  PlayerAvatar,
  Screen,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { formatDateTR, matchStatusLabel, matchStatusTone, positionLabel } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { OfficialLineupPlayer, OfficialWeekRow } from '@/lib/types';

interface OfficialWeeksData {
  weeks: OfficialWeekRow[];
}

async function loadOfficialWeeks(): Promise<OfficialWeeksData> {
  const { data, error } = await supabase.rpc('get_official_week_squads');
  if (error) throw error;
  const payload = (data ?? { weeks: [] }) as { weeks?: OfficialWeekRow[] };
  return { weeks: payload.weeks ?? [] };
}

export default function OfficialLineupsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<OfficialWeeksData>('official-week-squads', loadOfficialWeeks);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!data || data.weeks.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (selectedId && data.weeks.some((week) => week.match_id === selectedId)) return;
    if (paramId && data.weeks.some((week) => week.match_id === paramId)) {
      setSelectedId(paramId);
      return;
    }
    const withLineup = data.weeks.find((week) => week.lineup_a.length > 0 || week.lineup_b.length > 0);
    setSelectedId((withLineup ?? data.weeks[0]).match_id);
  }, [data, params.matchId, selectedId]);

  const selected = useMemo(
    () => (data?.weeks ?? []).find((week) => week.match_id === selectedId) ?? null,
    [data?.weeks, selectedId],
  );

  const header = (
    <BrandHeader
      title="Resmi Kadrolar"
      subtitle={selected ? `${selected.week_number}. Hafta · ${formatDateTR(selected.match_date)}` : 'Her haftanın resmi kadroları ve skorları'}
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Resmi kadrolar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Resmi kadrolar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }
  if (data.weeks.length === 0 || !selected) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="clipboard-outline"
          title="Henüz Resmi Kadro Yok"
          message="Yönetici haftalık resmi kadroları ve skorları girdiğinde bu bölümde görebilirsin."
        />
      </Screen>
    );
  }

  const hasScore = selected.team_a.score != null && selected.team_b.score != null;
  const hasLineups = selected.lineup_a.length > 0 || selected.lineup_b.length > 0;

  const renderLineup = (side: 'A' | 'B', teamName: string, score: number | null, lineup: OfficialLineupPlayer[]) => {
    const accent = side === 'A' ? colors.green : colors.gold;
    const accentBg = side === 'A' ? colors.greenBg : colors.goldBg;
    return (
      <Card key={side} style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
        <View style={styles.teamHead}>
          <View style={[styles.sideBadge, { backgroundColor: accentBg, borderColor: accent }]}>
            <Text style={[styles.sideBadgeText, { color: accent }]}>TAKIM {side}</Text>
          </View>
          <Text style={[type.h3, { flex: 1, marginLeft: spacing.xs }]} numberOfLines={1}>{teamName}</Text>
          <Text style={[styles.teamScore, { color: accent }]}>{score != null ? score : '—'}</Text>
        </View>
        <Text style={[type.small, { marginBottom: spacing.xs }]}>{lineup.length > 0 ? `${lineup.length} oyuncu resmi kadroda` : 'Resmi kadro henüz girilmedi'}</Text>
        {lineup.length === 0 ? (
          <Text style={type.bodyMuted}>Bu takımın resmi kadrosu yönetici tarafından henüz açıklanmadı.</Text>
        ) : (
          lineup.map((player, index) => (
            <View key={player.player_id} style={[styles.playerRow, index === 0 && { borderTopWidth: 0 }]}>
              <View style={styles.orderBox}>
                <Text style={styles.orderText}>{index + 1}</Text>
              </View>
              <PlayerAvatar name={player.full_name} jersey={player.jersey_number} size={34} />
              <View style={{ flex: 1, marginLeft: spacing.xs }}>
                <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{player.full_name}</Text>
                <Text style={type.small} numberOfLines={1}>
                  {player.jersey_number != null ? `#${player.jersey_number}` : 'Oyuncu'} · {positionLabel(player.position)}
                </Text>
              </View>
            </View>
          ))
        )}
      </Card>
    );
  };

  return (
    <Screen>
      {header}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.weekChips}>
          {data.weeks.map((week) => (
            <Chip
              key={week.match_id}
              label={`${week.week_number}. Hafta`}
              selected={week.match_id === selected.match_id}
              onPress={() => setSelectedId(week.match_id)}
            />
          ))}
        </ScrollView>

        <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
            <View style={{ flex: 1 }}>
              <Text style={type.label}>RESMİ HAFTA</Text>
              <Text style={[type.h3, { marginTop: 2 }]}>{selected.week_number}. Hafta</Text>
            </View>
            <Badge label={matchStatusLabel(selected.status)} tone={matchStatusTone(selected.status)} />
          </View>
          <Text style={[type.small, { marginBottom: spacing.sm }]}>{formatDateTR(selected.match_date)}</Text>
          <View style={styles.scoreBoard}>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={styles.scoreTeam} numberOfLines={2}>{selected.team_a.name}</Text>
              <View style={[styles.scoreBadge, { borderColor: 'rgba(57,216,120,0.4)' }]}>
                <Text style={[styles.scoreNumber, { color: colors.green }]}>{selected.team_a.score ?? '—'}</Text>
              </View>
            </View>
            <View style={styles.scoreDash}>
              <Text style={styles.scoreDashText}>-</Text>
              <Text style={styles.scoreLabel}>SKOR</Text>
            </View>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={styles.scoreTeam} numberOfLines={2}>{selected.team_b.name}</Text>
              <View style={[styles.scoreBadge, { borderColor: 'rgba(216,180,90,0.4)' }]}>
                <Text style={[styles.scoreNumber, { color: colors.gold }]}>{selected.team_b.score ?? '—'}</Text>
              </View>
            </View>
          </View>
        </Card>

        {hasLineups && selected.status !== 'completed' ? (
          <Notice
            tone="info"
            icon="information-circle-outline"
            message="Resmi kadro ve skor yayınlandı. Gol, asist ve fantasy puanları maç onaylandıktan sonra Maç Merkezi’nde açıklanır."
          />
        ) : null}

        {!hasLineups ? (
          <Card style={{ marginBottom: spacing.sm }}>
            <View style={{ alignItems: 'center', paddingVertical: spacing.md }}>
              <Text style={[type.h3, { textAlign: 'center' }]}>Bu haftanın resmi kadrosu henüz açıklanmadı</Text>
              <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.xs }]}>
                {selected.status === 'scheduled'
                  ? 'Yönetici kadro kilidinden sonra resmi A/B kadrolarını ve skoru girecek.'
                  : 'Yönetici resmi kadroyu girdiğinde burada görebilirsin.'}
              </Text>
            </View>
          </Card>
        ) : (
          <>
            {hasScore ? (
              <Text style={[type.small, { marginLeft: 4, marginBottom: spacing.xs, color: colors.goldSoft, fontFamily: font.bodyMedium, fontWeight: '700' }]}>
                Resmi Skor: {selected.team_a.name} {selected.team_a.score} - {selected.team_b.score} {selected.team_b.name}
              </Text>
            ) : null}
            {renderLineup('A', selected.team_a.name, selected.team_a.score, selected.lineup_a)}
            {renderLineup('B', selected.team_b.name, selected.team_b.score, selected.lineup_b)}
          </>
        )}

        {selected.lineup_a.length > 0 || selected.lineup_b.length > 0 || hasScore ? (
          <Button
            title={selected.status === 'completed' ? 'Maç Merkezinde Gör' : 'Maç Merkezine Git'}
            icon="football-outline"
            variant="secondary"
            onPress={() => router.push({ pathname: '/(tabs)/mac-merkezi', params: { matchId: selected.match_id } })}
            style={{ marginTop: spacing.xs }}
          />
        ) : null}

        <Text style={[type.small, { marginTop: spacing.sm, color: colors.dim, lineHeight: 18, textAlign: 'center' }]}>
          Resmi kadrolar ve maç skorları yalnızca lig yöneticisi tarafından girilir. Her yeni kayıt işlem geçmişine yazılır.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  scoreBoard: { flexDirection: 'row', alignItems: 'center' },
  scoreTeam: { ...type.h3, textAlign: 'center', fontSize: 14.5, marginBottom: spacing.xs, minHeight: 40 },
  scoreBadge: { width: 58, height: 52, borderRadius: radius.md, borderWidth: 1, backgroundColor: 'rgba(7,16,11,0.35)', alignItems: 'center', justifyContent: 'center' },
  scoreNumber: { fontFamily: font.displayBold, fontSize: 30, lineHeight: 34 },
  scoreDash: { alignItems: 'center', width: 36, marginTop: 14 },
  scoreDashText: { fontFamily: font.displayBold, fontSize: 26, color: colors.dim },
  scoreLabel: { ...type.label, fontSize: 9, letterSpacing: 1 },
  teamHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  sideBadge: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7, borderWidth: 1 },
  sideBadgeText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 9, letterSpacing: 0.4 },
  teamScore: { fontFamily: font.displayBold, fontSize: 26, lineHeight: 30 },
  playerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderTopWidth: 1, borderTopColor: colors.borderSoft },
  orderBox: { width: 22, height: 22, borderRadius: 6, backgroundColor: 'rgba(246,245,238,0.06)', alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  orderText: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 11, color: colors.muted },
});
