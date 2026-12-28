import React, { useMemo } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  GradientCard,
  LoadingState,
  OfflineNotice,
  PlayerAvatar,
  Screen,
  StackHeader,
} from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { FantasyCalculation, FantasyPlayerScoreRow, Match, WeeklyLeaderboardRow } from '@/lib/types';
import { formatDateTR, formatDateTimeTR, formatMultiplier, formatPoints, positionLabel } from '@/lib/format';

interface BreakdownData {
  match: Match | null;
  calculation: FantasyCalculation | null;
  scores: FantasyPlayerScoreRow[];
  weeklyRow: WeeklyLeaderboardRow | null;
}

async function loadBreakdown(matchId: string, userId: string): Promise<BreakdownData> {
  const [matchResult, calcResult, weeklyResult] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').eq('id', matchId).maybeSingle(),
    supabase.from('fantasy_score_calculations').select('*').eq('match_id', matchId).eq('status', 'published').maybeSingle(),
    supabase.from('v_weekly_leaderboard').select('*').eq('match_id', matchId).eq('user_id', userId).maybeSingle(),
  ]);
  if (matchResult.error) throw matchResult.error;
  if (calcResult.error) throw calcResult.error;
  if (weeklyResult.error) throw weeklyResult.error;

  const calculation = (calcResult.data as FantasyCalculation | null) ?? null;
  let scores: FantasyPlayerScoreRow[] = [];
  if (calculation) {
    const scoresResult = await supabase
      .from('fantasy_player_scores')
      .select('*, players(full_name, position, jersey_number, photo_url)')
      .eq('calculation_id', calculation.id)
      .eq('user_id', userId)
      .order('is_captain', { ascending: false })
      .order('final_points', { ascending: false });
    if (scoresResult.error) throw scoresResult.error;
    scores = (scoresResult.data ?? []) as FantasyPlayerScoreRow[];
  }
  return {
    match: (matchResult.data as Match | null) ?? null,
    calculation,
    scores,
    weeklyRow: (weeklyResult.data as WeeklyLeaderboardRow | null) ?? null,
  };
}

export default function PointBreakdownScreen() {
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { profile } = useAuth();
  const matchId = typeof params.matchId === 'string' ? params.matchId : null;
  const { data, loading, error, refreshing, refresh, stale } = useQuery<BreakdownData>(
    matchId && profile?.id ? `breakdown-screen:${matchId}:${profile.id}` : null,
    async () => {
      if (!matchId || !profile?.id) throw new Error('Puan detayı bulunamadı.');
      return loadBreakdown(matchId, profile.id);
    },
    { enabled: Boolean(matchId && profile?.id) },
  );

  const totalPoints = useMemo(
    () => (data?.scores ?? []).reduce((sum, score) => sum + Number(score.final_points || 0), 0),
    [data?.scores],
  );

  const header = (
    <StackHeader
      title="Puan Detayım"
      subtitle={data?.match ? `${data.match.week_number}. Hafta · Onaylanmış sonuç` : 'Fantasy puan dökümü'}
      fallback="/(tabs)"
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Puan detayın hazırlanıyor..." />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Puan detayı yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  if (!data.match) {
    return (
      <Screen>
        {header}
        <EmptyState icon="receipt-outline" title="Maç bulunamadı" message="Bu maça ait bir kayıt bulunamadı." />
      </Screen>
    );
  }

  const match = data.match;
  const teams = match.match_teams ?? [];
  const teamA = teams.find((team) => team.side === 'A');
  const teamB = teams.find((team) => team.side === 'B');
  const scoreA = teamA?.score ?? null;
  const scoreB = teamB?.score ?? null;
  const isDraw = scoreA !== null && scoreB !== null && scoreA === scoreB;

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <GradientCard style={{ padding: spacing.md, marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={type.label}>HAFTANIN PUANIN</Text>
            <View style={{ flex: 1 }} />
            {data.weeklyRow ? <Badge label={`${data.weeklyRow.rank}. Sıra`} tone="gold" icon="podium-outline" /> : null}
          </View>
          <Text style={styles.bigTotal}>{formatPoints(totalPoints)} <Text style={styles.bigTotalUnit}>PUAN</Text></Text>
          <Text style={styles.matchLine}>
            {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{scoreA ?? '—'} - {scoreB ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
          </Text>
          <Text style={type.small}>{formatDateTimeTR(match.match_date)}</Text>
          {isDraw ? (
            <Text style={[type.small, { marginTop: spacing.xs, color: colors.info }]}>Bu maç berabere bitti; galibiyet bonusu uygulanmadı.</Text>
          ) : null}
        </GradientCard>

        {!data.calculation || data.scores.length === 0 ? (
          <Card>
            <EmptyState
              icon="receipt-outline"
              title="Bu maç için puanın yok"
              message="Kadron bu maçta tamamlanmadığı için fantasy puanı hesaplanmadı. Tam 7 futbolcu ve 1 kaptanla tamamlanan kadrolar puan kazanır."
            />
          </Card>
        ) : (
          <>
            <Text style={[type.bodyMuted, { marginBottom: spacing.sm }]}>
              Aşağıda kadrondaki her futbolcunun resmi maç istatistiklerine göre puan dökümü yer alıyor. Kaptanının temel puanı 1,5 ile çarpılır.
            </Text>

            {data.scores.map((score) => {
              const isCaptain = score.is_captain;
              const participated = score.participated;
              const multiplier = Number(score.captain_multiplier || 1);
              return (
                <Card key={score.id} style={[styles.playerCard, isCaptain && { borderColor: colors.gold, backgroundColor: '#1A2619' }]} padding={spacing.sm}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <PlayerAvatar
                      name={score.players?.full_name ?? 'Oyuncu'}
                      photoUrl={score.players?.photo_url}
                      jersey={score.players?.jersey_number}
                      size={46}
                    />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={[type.h3, { fontSize: 15 }]} numberOfLines={1}>
                        {isCaptain ? 'KAPTAN: ' : ''}{score.players?.full_name ?? 'Oyuncu'}
                      </Text>
                      <Text style={type.small}>
                        {score.players ? positionLabel(score.players.position) : 'Oyuncu'} · {participated ? (score.winning_team ? 'Kazanan takımda oynadı' : 'Oynadı') : 'Oynamadı'}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', marginLeft: spacing.xs }}>
                      <Text style={[styles.rowTotal, { color: participated ? (Number(score.final_points) > 0 ? colors.gold : colors.muted) : colors.muted }]}>
                        {formatPoints(score.final_points)}
                      </Text>
                      <Text style={type.small}>PUAN</Text>
                    </View>
                  </View>

                  <View style={styles.breakdownBox}>
                    {participated ? (
                      <>
                        <View style={styles.lineRow}>
                          <Text style={type.bodyMuted}>Galibiyet bonusu</Text>
                          <Text style={[styles.lineValue, score.winning_team && { color: colors.green }]}>
                            +{formatPoints(score.winning_bonus_points, true)}
                          </Text>
                        </View>
                        <View style={styles.lineRow}>
                          <Text style={type.bodyMuted}>{score.goals} Gol</Text>
                          <Text style={styles.lineValue}>+{formatPoints(score.goal_points, true)}</Text>
                        </View>
                        <View style={styles.lineRow}>
                          <Text style={type.bodyMuted}>{score.assists} Asist</Text>
                          <Text style={styles.lineValue}>+{formatPoints(score.assist_points, true)}</Text>
                        </View>
                        <View style={styles.smallDivider} />
                        <View style={styles.lineRow}>
                          <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]}>Temel puan</Text>
                          <Text style={[type.h3]}>{formatPoints(score.base_points, true)}</Text>
                        </View>
                        <View style={styles.lineRow}>
                          <Text style={type.bodyMuted}>Kaptan çarpanı</Text>
                          <Text style={[styles.lineValue, isCaptain && { color: colors.gold }]}>
                            {isCaptain ? `${formatMultiplier(multiplier)} (kaptan)` : `${formatMultiplier(multiplier)} (kaptan değil)`}
                          </Text>
                        </View>
                        <View style={styles.smallDivider} />
                        <View style={styles.lineRow}>
                          <Text style={[type.h3, { color: colors.gold }]}>TOPLAM</Text>
                          <Text style={[type.h2, { color: colors.gold }]}>{formatPoints(score.final_points)} PUAN</Text>
                        </View>
                      </>
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Ionicons name="remove-circle-outline" size={18} color={colors.muted} />
                        <Text style={[type.bodyMuted, { flex: 1, marginLeft: spacing.xs }]}>
                          Bu maçta fiilen oynamadı. Oyuncuya puan verilmez{isCaptain ? '; kaptan çarpanı da uygulanmaz' : ''}.
                        </Text>
                        <Text style={[type.h3, { color: colors.muted }]}>0 PUAN</Text>
                      </View>
                    )}
                  </View>
                </Card>
              );
            })}

            <Card style={{ marginTop: spacing.xs }} padding={spacing.sm}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="calculator-outline" size={18} color={colors.gold} />
                <Text style={[type.body, { flex: 1, marginLeft: spacing.xs, fontFamily: font.bodyMedium, fontWeight: '700' }]}>Genel Toplam</Text>
                <Text style={[type.h2, { color: colors.gold }]}>{formatPoints(totalPoints)} PUAN</Text>
              </View>
              <Text style={[type.small, { marginTop: spacing.xs, lineHeight: 18 }]}>
                Genel toplam, tüm oyuncuların kaptan çarpanı uygulanmış puanlarının toplamıdır. Resmi puanlama: galibiyet +4, gol +3, asist +2, kaptan ×1,5; beraberlikte galibiyet bonusu verilmez.
              </Text>
            </Card>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  bigTotal: { fontFamily: font.displayBold, fontSize: 44, lineHeight: 50, color: colors.gold, marginTop: spacing.xs },
  bigTotalUnit: { fontSize: 18, letterSpacing: 1.5, color: colors.goldSoft },
  matchLine: { ...type.h3, marginTop: spacing.xs, lineHeight: 22 },
  playerCard: { marginBottom: spacing.sm },
  rowTotal: { fontFamily: font.displayBold, fontSize: 26, lineHeight: 30 },
  breakdownBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    backgroundColor: 'rgba(7,16,11,0.34)',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.xs,
  },
  lineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4, gap: spacing.sm },
  lineValue: { ...type.body, fontFamily: font.bodyMedium, fontWeight: '600', color: colors.text, textAlign: 'right', flexShrink: 1 },
  smallDivider: { height: 1, backgroundColor: colors.borderSoft, marginVertical: 4 },
});
