import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar,
  Badge,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  GradientCard,
  LoadingState,
  OfflineNotice,
  Screen,
  StackHeader,
  type IconName,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { AwardType, Match, WeeklyAward } from '@/lib/types';
import { AWARD_DESCRIPTIONS, AWARD_ICONS, AWARD_LABELS, formatDateTR, formatPoints } from '@/lib/format';

interface AwardsData {
  matches: Match[];
  awards: WeeklyAward[];
}

async function loadAwardsData(): Promise<AwardsData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesResult, awardsResult] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').eq('status', 'completed').order('match_date', { ascending: false }),
    supabase.from('weekly_awards').select('*'),
  ]);
  if (matchesResult.error) throw matchesResult.error;
  if (awardsResult.error) throw awardsResult.error;
  return { matches: (matchesResult.data ?? []) as Match[], awards: (awardsResult.data ?? []) as WeeklyAward[] };
}

const AWARD_ORDER: AwardType[] = ['weekly_champion', 'best_fantasy_manager', 'top_scorer', 'best_captain', 'most_selected'];

function detailText(value: unknown, fallback = '—'): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (typeof value === 'number') return formatPoints(value);
  return fallback;
}

function AwardCard({
  awardType,
  awards,
  match,
}: {
  awardType: AwardType;
  awards: WeeklyAward[];
  match: Match;
}) {
  const teams = match.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const shared = awards.length > 1;
  const icon = AWARD_ICONS[awardType] as IconName;
  const accent = awardType === 'weekly_champion' || awardType === 'best_fantasy_manager' ? colors.gold : awardType === 'top_scorer' ? colors.green : colors.info;

  const renderEntry = (award: WeeklyAward) => {
    const d = award.details ?? {};
    if (awardType === 'weekly_champion') {
      return {
        name: detailText(d.team_name, 'Kazanan takım'),
        sub: `Maç sonucu: ${teamA?.name ?? 'Takım A'} ${detailText(d.score_a)} - ${detailText(d.score_b)} ${teamB?.name ?? 'Takım B'}`,
        value: `${formatPoints(award.value)} gol`,
      };
    }
    if (awardType === 'best_fantasy_manager') {
      return {
        name: detailText(d.manager_name, 'Fantasy yöneticisi'),
        sub: `${match.week_number}. haftanın en yüksek fantasy puanı`,
        value: formatPoints(award.value, true),
      };
    }
    if (awardType === 'top_scorer') {
      return {
        name: detailText(d.player_name, 'Futbolcu'),
        sub: `${detailText(d.assists, '0')} asist · ${d.team_side === 'B' ? teamB?.name : teamA?.name}`,
        value: `${formatPoints(award.value)} gol`,
      };
    }
    if (awardType === 'best_captain') {
      return {
        name: detailText(d.manager_name, 'Fantasy yöneticisi'),
        sub: `Kaptan: ${detailText(d.player_name, 'Futbolcu')} · temel puan ${formatPoints(d.base_points)} × 1,5`,
        value: formatPoints(award.value, true),
      };
    }
    return {
      name: detailText(d.player_name, 'Futbolcu'),
      sub: `${detailText(award.value)} kez seçildi · ${detailText(d.completed_teams)} tamamlanmış kadro`,
      value: `${formatPoints(award.value)} kez`,
    };
  };

  return (
    <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={[styles.awardIcon, { backgroundColor: `${accent}1F`, borderColor: `${accent}66` }]}>
          <Ionicons name={icon} size={21} color={accent} />
        </View>
        <View style={{ flex: 1, marginLeft: spacing.sm }}>
          <Text style={type.label}>{AWARD_LABELS[awardType].toLocaleUpperCase('tr-TR')}</Text>
          <Text style={type.small}>{AWARD_DESCRIPTIONS[awardType]}</Text>
        </View>
        {shared ? <Badge label="Paylaşıldı" tone="gold" size="sm" /> : null}
      </View>

      {awards.length === 0 ? (
        <View style={styles.emptyAward}>
          <Ionicons name="remove-circle-outline" size={16} color={colors.dim} />
          <Text style={[type.small, { marginLeft: 6, flex: 1 }]}>Bu hafta bu ödül için uygun sonuç oluşmadı.</Text>
        </View>
      ) : (
        awards.map((award) => {
          const entry = renderEntry(award);
          return (
            <View key={award.id} style={styles.awardRow}>
              <Avatar name={entry.name} size={38} highlight={accent === colors.gold} />
              <View style={{ flex: 1, marginLeft: spacing.sm, marginRight: spacing.xs }}>
                <Text style={[type.h3, { fontSize: 15 }]} numberOfLines={1}>{entry.name}</Text>
                <Text style={type.small} numberOfLines={2}>{entry.sub}</Text>
              </View>
              <Text style={[styles.awardValue, { color: accent }]}>{entry.value}</Text>
            </View>
          );
        })
      )}
    </Card>
  );
}

export default function AwardsScreen() {
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<AwardsData>('awards', loadAwardsData);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!data || data.matches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && data.matches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && data.matches.some((match) => match.id === selectedId)) return;
    setSelectedId(data.matches[0].id);
  }, [data, params.matchId, selectedId]);

  const selectedMatch = useMemo(
    () => (data?.matches ?? []).find((match) => match.id === selectedId) ?? null,
    [data?.matches, selectedId],
  );

  const header = (
    <StackHeader
      title="Ödüller"
      subtitle={selectedMatch ? `${selectedMatch.week_number}. Hafta · ${formatDateTR(selectedMatch.match_date)}` : 'Haftanın ödülleri'}
      fallback="/(tabs)"
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Ödüller yükleniyor..." />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Ödüller yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (data.matches.length === 0 || !selectedMatch) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="trophy-outline"
          title="Henüz Açıklanmış Ödül Yok"
          message="Haftanın ilk maçı onaylandığında Haftanın Şampiyonu, en iyi fantasy yöneticisi, golcüsü, kaptan tercihi ve en çok seçilen oyuncu burada açıklanacak."
        />
      </Screen>
    );
  }

  const teams = selectedMatch.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const matchAwards = data.awards.filter((award) => award.match_id === selectedMatch.id);

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.weekChips}>
          {data.matches.map((match) => (
            <Chip key={match.id} label={`${match.week_number}. Hafta`} selected={match.id === selectedMatch.id} onPress={() => setSelectedId(match.id)} />
          ))}
        </ScrollView>

        <GradientCard style={styles.hero}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={styles.heroIcon}>
              <Ionicons name="trophy" size={26} color={colors.gold} />
            </View>
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={type.label}>HAFTANIN ÖDÜLLERİ</Text>
              <Text style={[type.h2, { marginTop: 2 }]}>{selectedMatch.week_number}. Hafta</Text>
              <Text style={type.small}>{formatDateTR(selectedMatch.match_date)}</Text>
            </View>
          </View>
          <View style={styles.heroScore}>
            <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>{teamA?.name ?? 'Takım A'}</Text>
            <Text style={styles.heroScoreText}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text>
            <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700', textAlign: 'right' }]} numberOfLines={1}>{teamB?.name ?? 'Takım B'}</Text>
          </View>
        </GradientCard>

        {AWARD_ORDER.map((awardType) => (
          <AwardCard
            key={awardType}
            awardType={awardType}
            match={selectedMatch}
            awards={matchAwards.filter((award) => award.award_type === awardType)}
          />
        ))}

        <Text style={[type.small, { textAlign: 'center', marginTop: spacing.xs, lineHeight: 18 }]}>
          Ödüller maç onaylandığında resmi istatistiklerden otomatik hesaplanır. Birden fazla yönetici veya futbolcu aynı dereceyi paylaşırsa ödül paylaşılır.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.sm },
  hero: { padding: spacing.md, marginBottom: spacing.md },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroScore: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, backgroundColor: 'rgba(7,16,11,0.45)', borderRadius: radius.md, padding: spacing.sm },
  heroScoreText: { fontFamily: font.displayBold, fontSize: 24, color: colors.gold, marginHorizontal: spacing.sm },
  awardIcon: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyAward: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, backgroundColor: 'rgba(7,16,11,0.35)', borderRadius: radius.sm, padding: spacing.sm },
  awardRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.borderSoft },
  awardValue: { fontFamily: font.displayBold, fontSize: 18, lineHeight: 23, textAlign: 'right', maxWidth: 110 },
});
