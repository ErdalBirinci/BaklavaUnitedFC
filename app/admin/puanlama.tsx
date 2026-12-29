import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  KeyValueRow,
  LoadingState,
  Notice,
  OfflineNotice,
  Screen,
  SectionTitle,
  StackHeader,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTR, formatDateTimeTR, formatMultiplier, formatPoints, formatShortDateTimeTR, matchStatusLabel, matchStatusTone } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { CalculationTeamBreakdown, FantasyCalculation, Match, ScoringRule, Season } from '@/lib/types';

interface ScoringAdminData {
  seasons: Season[];
  rules: ScoringRule[];
  matches: Match[];
  calculations: FantasyCalculation[];
}

async function loadScoringAdmin(): Promise<ScoringAdminData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [seasonsRes, rulesRes, matchesRes, calculationsRes] = await Promise.all([
    supabase.from('seasons').select('*').order('starts_on', { ascending: false }),
    supabase.from('scoring_rules').select('*'),
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('fantasy_score_calculations').select('*').order('created_at', { ascending: false }),
  ]);
  if (seasonsRes.error) throw seasonsRes.error;
  if (rulesRes.error) throw rulesRes.error;
  if (matchesRes.error) throw matchesRes.error;
  if (calculationsRes.error) throw calculationsRes.error;
  return {
    seasons: (seasonsRes.data ?? []) as Season[],
    rules: (rulesRes.data ?? []) as ScoringRule[],
    matches: (matchesRes.data ?? []) as Match[],
    calculations: (calculationsRes.data ?? []) as FantasyCalculation[],
  };
}

interface CalcBreakdown {
  winning_side?: 'A' | 'B' | null;
  score_a?: number;
  score_b?: number;
  teams?: CalculationTeamBreakdown[];
}

export default function AdminScoringScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ matchId?: string }>();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<ScoringAdminData>('admin-scoring', loadScoringAdmin);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedTeam, setExpandedTeam] = useState<string | null>(null);
  const [recalculating, setRecalculating] = useState(false);

  const completedMatches = useMemo(
    () => (data?.matches ?? []).filter((match) => match.status === 'completed').sort((a, b) => new Date(b.match_date).getTime() - new Date(a.match_date).getTime()),
    [data?.matches],
  );

  useEffect(() => {
    if (!data || completedMatches.length === 0) return;
    const paramId = typeof params.matchId === 'string' ? params.matchId : null;
    if (paramId && completedMatches.some((match) => match.id === paramId)) {
      if (selectedId !== paramId) setSelectedId(paramId);
      return;
    }
    if (selectedId && completedMatches.some((match) => match.id === selectedId)) return;
    setSelectedId(completedMatches[0].id);
  }, [data, completedMatches, params.matchId, selectedId]);

  const selectedMatch = useMemo(() => completedMatches.find((match) => match.id === selectedId) ?? null, [completedMatches, selectedId]);
  const activeSeason = useMemo(() => data?.seasons.find((season) => season.is_active) ?? null, [data?.seasons]);
  const rule = useMemo(() => {
    if (!data) return null;
    if (selectedMatch) {
      const found = data.rules.find((item) => item.season_id === selectedMatch.season_id && item.is_active);
      if (found) return found;
    }
    return data.rules.find((item) => activeSeason && item.season_id === activeSeason.id && item.is_active) ?? data.rules.find((item) => item.is_active) ?? data.rules[0] ?? null;
  }, [data, selectedMatch, activeSeason]);

  const matchCalcs = useMemo(
    () => (data?.calculations ?? []).filter((calc) => calc.match_id === selectedId).sort((a, b) => b.version - a.version),
    [data?.calculations, selectedId],
  );
  const published = matchCalcs.find((calc) => calc.status === 'published') ?? null;

  const rankedTeams = useMemo(() => {
    const breakdown = (published?.breakdown ?? {}) as CalcBreakdown;
    const teams = [...(breakdown.teams ?? [])].sort((a, b) => b.total_points - a.total_points);
    return teams.map((team) => ({
      ...team,
      rank: 1 + teams.filter((other) => other.total_points > team.total_points).length,
    }));
  }, [published]);

  useEffect(() => {
    setExpandedTeam(null);
  }, [selectedId]);

  const recalculate = () => {
    if (!selectedMatch) return;
    Alert.alert(
      'Puanları Yeniden Hesapla',
      `${selectedMatch.week_number}. hafta maçının puanları resmi istatistiklerden yeniden hesaplanacak. Kaynak veri değişmediyse sistem aynı sonucu döndürür ve yeni sürüm oluşturmaz (idempotent). Değişiklik varsa yeni bir sürüm yayınlanır, sıralamalar ve ödüller güncellenir, üyelere bilgi verilir.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Yeniden Hesapla',
          onPress: async () => {
            setRecalculating(true);
            try {
              const { data: result, error: rpcError } = await supabase.rpc('admin_recalculate_match', { p_match_id: selectedMatch.id });
              if (rpcError) throw rpcError;
              const res = result as { idempotent?: boolean; version?: number; message?: string } | null;
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
              await refresh();
              Alert.alert(
                res?.idempotent ? 'Değişiklik Yok' : 'Puanlar Yeniden Hesaplandı',
                res?.idempotent
                  ? res?.message ?? 'Puanlar güncel. Değişiklik bulunmadı.'
                  : `Yeni hesaplama sürümü yayınlandı (sürüm ${res?.version ?? '—'}). Sıralamalar ve ödüller güncellendi; üyelere bilgi verildi.`,
              );
            } catch (err) {
              Alert.alert('Yeniden Hesaplanamadı', getErrorMessage(err, 'Puanlar yeniden hesaplanamadı. Lütfen tekrar deneyin.'));
            } finally {
              setRecalculating(false);
            }
          },
        },
      ],
    );
  };

  const header = <StackHeader title="Puan Hesaplama" subtitle="Kural, hesaplama geçmişi ve yeniden hesaplama" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Puanlama verileri yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Puanlama ekranı yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        <SectionTitle title="Resmi Puanlama Kuralı" subtitle={rule ? `${activeSeason?.name ?? selectedMatch?.season_id ?? 'Sezon'} · sabit kurallar` : 'Aktif sezon kuralı'} />
        <Card style={{ marginBottom: spacing.md }} padding={spacing.sm}>
          {rule ? (
            <>
              <KeyValueRow label="Kazanan takımda oynama bonusu" value={`+${formatPoints(rule.winning_team_bonus)} puan`} strong />
              <KeyValueRow label="Gol başına puan" value={`+${formatPoints(rule.goal_points)} puan`} strong />
              <KeyValueRow label="Asist başına puan" value={`+${formatPoints(rule.assist_points)} puan`} strong />
              <KeyValueRow label="Kaptan çarpanı" value={formatMultiplier(rule.captain_multiplier)} strong />
              <KeyValueRow label="Diğer oyuncular" value="1,0x" />
              <View style={styles.formulaBox}>
                <Text style={styles.formulaText}>Temel puan = Galibiyet bonusu + (Gol × {formatPoints(rule.goal_points)}) + (Asist × {formatPoints(rule.assist_points)})</Text>
                <Text style={styles.formulaText}>Final puan = Temel puan × Kaptan çarpanı</Text>
              </View>
            </>
          ) : (
            <Text style={type.bodyMuted}>Bu sezon için puanlama kuralı bulunamadı. Önce Sezon Yönetimi bölümünden bir sezon oluşturun.</Text>
          )}
          <Text style={[type.small, { marginTop: spacing.xs, lineHeight: 18 }]}>
            Puanlama kuralları sabittir ve lig ayarlarından değiştirilemez. Beraberlikte galibiyet bonusu verilmez; oynamayan oyuncu 0 puan alır. Puanlar 2 ondalık basamağa kadar kesin saklanır.
          </Text>
        </Card>

        {completedMatches.length === 0 || !selectedMatch ? (
          <EmptyState
            icon="calculator-outline"
            title="Hesaplanmış Maç Yok"
            message="Bir maç onaylandığında fantasy puanları otomatik hesaplanır ve burada sürüm geçmişiyle birlikte görünür."
            actionLabel="Maç Onayına Git"
            onAction={() => router.push('/admin/onay')}
          />
        ) : (
          <>
            <SectionTitle title="Tamamlanmış Maçlar" subtitle="Hesaplamaları incelemek için hafta seçin" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.weekChips}>
              {completedMatches.map((match) => (
                <Chip key={match.id} label={`${match.week_number}. Hafta`} selected={match.id === selectedMatch.id} onPress={() => setSelectedId(match.id)} />
              ))}
            </ScrollView>

            <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Badge label={`${selectedMatch.week_number}. Hafta`} tone="gold" />
                <View style={{ flex: 1 }} />
                <Badge label={matchStatusLabel(selectedMatch.status)} tone={matchStatusTone(selectedMatch.status)} />
              </View>
              <Text style={[type.h3, { marginTop: spacing.sm }]}>
                {(selectedMatch.match_teams ?? []).find((team) => team.side === 'A')?.name ?? 'Takım A'}{' '}
                <Text style={{ color: colors.gold }}>
                  {(selectedMatch.match_teams ?? []).find((team) => team.side === 'A')?.score ?? '—'} - {(selectedMatch.match_teams ?? []).find((team) => team.side === 'B')?.score ?? '—'}
                </Text>{' '}
                {(selectedMatch.match_teams ?? []).find((team) => team.side === 'B')?.name ?? 'Takım B'}
              </Text>
              <Text style={[type.small, { marginTop: 3 }]}>{formatDateTimeTR(selectedMatch.match_date)} · Onay: {selectedMatch.approved_at ? formatShortDateTimeTR(selectedMatch.approved_at) : '—'}</Text>
              <Button
                title="Puanları Yeniden Hesapla"
                icon="refresh-outline"
                variant="goldOutline"
                size="sm"
                onPress={recalculate}
                loading={recalculating}
                disabled={recalculating}
                style={{ marginTop: spacing.sm }}
              />
              <Text style={[type.small, { marginTop: spacing.xs, lineHeight: 17 }]}>
                Kaynak veri özeti (kural, skorlar, istatistikler ve son kilitli kadro anlık görüntüleri) değişmediyse yeniden hesaplama yeni sürüm oluşturmaz.
              </Text>
            </Card>

            {!published ? (
              <Notice tone="warning" icon="alert-circle-outline" title="Yayınlanmış hesaplama bulunamadı" message="Bu tamamlanmış maç için yayınlanmış bir hesaplama kaydı yok. “Puanları Yeniden Hesapla” düğmesiyle hesaplamayı oluşturabilirsin." />
            ) : (
              <>
                <Card style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[type.h3, { flex: 1 }]}>Yayınlanan Hesaplama</Text>
                    <Badge label={`Sürüm ${published.version}`} tone="green" />
                  </View>
                  <Text style={[type.small, { marginTop: 4 }]}>
                    Hesaplama zamanı: {formatDateTimeTR(published.calculated_at)}
                  </Text>
                  <Text style={[type.small, { marginTop: 2 }]}>
                    Kazanan taraf: {((published.breakdown as CalcBreakdown).winning_side ?? null) === 'A'
                      ? (selectedMatch.match_teams ?? []).find((team) => team.side === 'A')?.name ?? 'Takım A'
                      : ((published.breakdown as CalcBreakdown).winning_side ?? null) === 'B'
                        ? (selectedMatch.match_teams ?? []).find((team) => team.side === 'B')?.name ?? 'Takım B'
                        : 'Beraberlik (galibiyet bonusu yok)'}
                    {' · '}{rankedTeams.length} tamamlanmış kadro
                  </Text>
                </Card>

                {rankedTeams.length === 0 ? (
                  <Notice tone="info" icon="information-circle-outline" message="Bu maçta tamamlanmış kadro bulunmadığı için yönetici puanı oluşmadı." />
                ) : (
                  rankedTeams.map((team) => {
                    const open = expandedTeam === team.user_id;
                    return (
                      <Card key={team.user_id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <View style={styles.rankBadge}><Text style={styles.rankText}>{team.rank}.</Text></View>
                          <View style={{ flex: 1, marginLeft: spacing.sm }}>
                            <Text style={type.h3} numberOfLines={1}>{team.manager_name}</Text>
                            <Text style={type.small}>Kadro anlık görüntüsü sürüm {team.snapshot_version} · {team.players.length} futbolcu</Text>
                          </View>
                          <Text style={styles.totalPoints}>{formatPoints(team.total_points, true)}</Text>
                        </View>
                        <View style={styles.actions}>
                          <Button
                            title={open ? 'Detayı Gizle' : 'Puan Dökümünü Gör'}
                            icon={open ? 'chevron-up-outline' : 'chevron-down-outline'}
                            variant="secondary"
                            size="sm"
                            fullWidth={false}
                            onPress={() => setExpandedTeam(open ? null : team.user_id)}
                          />
                        </View>
                        {open ? (
                          <View style={styles.breakdownWrap}>
                            {[...team.players]
                              .sort((a, b) => Number(b.is_captain) - Number(a.is_captain) || b.final_points - a.final_points)
                              .map((player) => (
                                <View key={`${player.player_id}${player.is_captain ? '-c' : ''}`} style={styles.playerRow}>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                                    <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 13.5 }]}>{player.player_name}</Text>
                                    {player.is_captain ? <Badge label="Kaptan" tone="gold" size="sm" /> : null}
                                  </View>
                                  {!player.participated ? (
                                    <Text style={[type.small, { marginTop: 2 }]}>Maçta oynamadı · 0 puan</Text>
                                  ) : (
                                    <Text style={[type.small, { marginTop: 2, lineHeight: 17 }]}>
                                      Galibiyet +{formatPoints(player.winning_bonus_points)} · Gol {player.goals} × 3 = +{formatPoints(player.goal_points)} · Asist {player.assists} × 2 = +{formatPoints(player.assist_points)} · Temel {formatPoints(player.base_points)} × {formatPoints(player.captain_multiplier)} = <Text style={{ color: colors.gold, fontFamily: font.bodyMedium, fontWeight: '700' }}>{formatPoints(player.final_points)} puan</Text>
                                    </Text>
                                  )}
                                </View>
                              ))}
                            <View style={styles.totalRow}>
                              <Text style={[type.label, { color: colors.gold }]}>TAKIM TOPLAMI</Text>
                              <Text style={[styles.totalPoints, { fontSize: 20 }]}>{formatPoints(team.total_points, true)}</Text>
                            </View>
                          </View>
                        ) : null}
                      </Card>
                    );
                  })
                )}

                <SectionTitle title="Hesaplama Geçmişi" subtitle="Bu maç için tüm sürümler" style={{ marginTop: spacing.sm }} />
                {matchCalcs.map((calc) => (
                  <Card key={calc.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Ionicons name={calc.status === 'published' ? 'checkmark-circle' : 'time-outline'} size={17} color={calc.status === 'published' ? colors.green : colors.muted} />
                      <Text style={[type.h3, { fontSize: 14.5, marginLeft: spacing.xs, flex: 1 }]}>Sürüm {calc.version}</Text>
                      <Badge label={calc.status === 'published' ? 'Yayında' : 'Eski Sürüm'} tone={calc.status === 'published' ? 'green' : 'muted'} size="sm" />
                    </View>
                    <Text style={[type.small, { marginTop: 4 }]}>Hesaplandı: {formatShortDateTimeTR(calc.calculated_at)} · {Object.keys(calc.team_totals ?? {}).length} kadro</Text>
                    {calc.source_hash ? <Text style={[type.small, { marginTop: 1 }]}>Kaynak özeti: {calc.source_hash.slice(0, 12)}…</Text> : null}
                  </Card>
                ))}
              </>
            )}

            <Text style={[type.small, { textAlign: 'center', marginTop: spacing.md, color: colors.dim, lineHeight: 18 }]}>
              {formatDateTR(selectedMatch.match_date)} maçı · Eski hesaplama sürümleri silinmez, geçmiş kayıtlar korunur.
            </Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  weekChips: { gap: spacing.xs, paddingVertical: 2, paddingRight: spacing.md, marginBottom: spacing.xs },
  formulaBox: { backgroundColor: 'rgba(7,16,11,0.45)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSoft, padding: spacing.sm, marginTop: spacing.xs },
  formulaText: { ...type.body, fontFamily: font.bodyMedium, fontWeight: '600', fontSize: 13, lineHeight: 19 },
  rankBadge: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.goldBg, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  rankText: { fontFamily: font.displayBold, fontSize: 14, color: colors.gold },
  totalPoints: { fontFamily: font.displayBold, fontSize: 20, lineHeight: 24, color: colors.gold, marginLeft: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  breakdownWrap: { marginTop: spacing.sm, backgroundColor: 'rgba(7,16,11,0.35)', borderRadius: radius.md, padding: spacing.sm },
  playerRow: { paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xs },
});
