import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '@/lib/alert';
import { BrandHeader, Badge, Button, Card, EmptyState, ErrorState, GradientCard, IconButton, OfflineNotice, ProgressBar, Screen, SectionTitle, SkeletonCards, StatTile } from '@/components/ui';
import { Countdown } from '@/components/Countdown';
import { Pitch } from '@/components/Pitch';
import { Avatar } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { HomeDashboard, Player, TeamStatus } from '@/lib/types';
import { formatDateTR, formatDateTimeTR, formatDeadlineTR, formatPoints, formatTimeTR, matchStatusLabel, matchStatusTone, teamStatusLabel, teamStatusTone } from '@/lib/format';

interface HomeData extends HomeDashboard {
  squadPlayers: Player[];
  captainPlayerId: string | null;
  squadPoints: Record<string, number>;
}

async function loadHomeDashboard(): Promise<HomeData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const { data, error } = await supabase.rpc('get_home_dashboard');
  if (error) throw error;
  if (!data) throw new Error('Ana sayfa verileri alınamadı.');
  const dashboard = data as HomeDashboard;

  let squadPlayers: Player[] = [];
  let captainPlayerId: string | null = null;
  const squadPoints: Record<string, number> = {};
  const matchId = dashboard.current_match?.id;
  if (matchId && dashboard.my_team.pick_count > 0) {
    const { data: team, error: teamError } = await supabase
      .from('fantasy_teams')
      .select('id')
      .eq('match_id', matchId)
      .eq('user_id', dashboard.profile.id)
      .maybeSingle();
    if (teamError) throw teamError;
    if (team?.id) {
      const { data: picks, error: picksError } = await supabase
        .from('fantasy_picks')
        .select('player_id, is_captain, pick_order')
        .eq('fantasy_team_id', team.id)
        .order('pick_order', { ascending: true });
      if (picksError) throw picksError;
      const pickList = picks ?? [];
      if (pickList.length > 0) {
        const { data: players, error: playersError } = await supabase
          .from('players')
          .select('*')
          .in('id', pickList.map((pick) => pick.player_id));
        if (playersError) throw playersError;
        const byId = new Map(((players as Player[] | null) ?? []).map((player) => [player.id, player]));
        squadPlayers = pickList
          .map((pick) => byId.get(pick.player_id))
          .filter((player): player is Player => Boolean(player));
        captainPlayerId = pickList.find((pick) => pick.is_captain)?.player_id ?? null;

        if (dashboard.current_match?.status === 'completed') {
          const { data: calculation, error: calcError } = await supabase
            .from('fantasy_score_calculations')
            .select('id')
            .eq('match_id', matchId)
            .eq('status', 'published')
            .maybeSingle();
          if (calcError) throw calcError;
          if (calculation?.id) {
            const { data: scores, error: scoresError } = await supabase
              .from('fantasy_player_scores')
              .select('player_id, final_points')
              .eq('calculation_id', calculation.id)
              .eq('user_id', dashboard.profile.id);
            if (scoresError) throw scoresError;
            for (const score of scores ?? []) {
              squadPoints[score.player_id as string] = Number(score.final_points ?? 0);
            }
          }
        }
      }
    }
  }

  return { ...dashboard, squadPlayers, captainPlayerId, squadPoints };
}

function greetingForHelsinki(serverTimeIso: string): string {
  const hour = Number(formatTimeTR(serverTimeIso).slice(0, 2));
  if (!Number.isFinite(hour)) return 'Merhaba';
  if (hour >= 5 && hour < 12) return 'Günaydın';
  if (hour >= 12 && hour < 18) return 'İyi günler';
  return 'İyi akşamlar';
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}

function teamCtaLabel(status: TeamStatus): string {
  switch (status) {
    case 'none':
      return 'Kadronu Oluştur';
    case 'draft':
      return 'Kadronu Tamamla';
    case 'submitted':
      return 'Kadroyu Düzenle';
    case 'locked':
      return 'Kadronu Gör';
    default:
      return 'Kadromu Gör';
  }
}

export default function HomeScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const { unreadCount } = useNotifications();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<HomeData>('home-dashboard', loadHomeDashboard);
  const [captainBusy, setCaptainBusy] = useState(false);

  useEffect(() => {
    const channel = supabase
      .channel('home-matches-live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches' }, () => {
        refresh().catch(() => undefined);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refresh]);

  const displayName = data?.profile.full_name || profile?.full_name || '';
  const greeting = data?.server_time ? greetingForHelsinki(data.server_time) : 'Merhaba';
  const header = (
    <BrandHeader
      title={displayName ? `${greeting}, ${firstName(displayName)}` : 'Ana Sayfa'}
      subtitle={data?.season?.name ?? 'Baklava United FC'}
      right={
        <IconButton
          icon="notifications-outline"
          label="Bildirimler"
          badge={unreadCount}
          onPress={() => router.push('/bildirimler')}
        />
      }
    />
  );

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <SkeletonCards count={4} />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Ana sayfa yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

  const match = data.current_match;
  const teamStatus = data.my_team.status;
  const weekly = data.my_weekly;
  const season = data.my_season;
  const highest = data.highest_weekly;
  const matchLocked = match ? !['scheduled', 'postponed', 'cancelled'].includes(match.status) : false;
  const canEdit = match?.status === 'scheduled';

  const openTeam = () => router.push('/(tabs)/takimim');
  const openMatch = () => router.push('/(tabs)/mac-merkezi');
  const squadPlayers = data.squadPlayers ?? [];

  const changeCaptain = async (playerId: string) => {
    if (!canEdit || !match || captainBusy) return;
    if (!squadPlayers.some((player) => player.id === playerId)) return;
    setCaptainBusy(true);
    try {
      const { error: captainError } = await supabase.rpc('set_fantasy_captain', {
        p_match_id: match.id,
        p_player_id: playerId,
      });
      if (captainError) throw captainError;
      await refresh();
    } catch (err) {
      Alert.alert(
        'Kaptan Değiştirilemedi',
        isNetworkError(err) ? 'Kaptan değiştirmek için internet bağlantısı gerekli.' : getErrorMessage(err, 'Kaptan değiştirilemedi. Lütfen tekrar deneyin.'),
      );
    } finally {
      setCaptainBusy(false);
    }
  };

  return (
    <Screen>
      {header}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh().catch(() => undefined)} tintColor={colors.gold} colors={[colors.gold]} progressBackgroundColor={colors.surface} />}
      >
        {stale && error ? <OfflineNotice message={`${error} Kayıtlı son veriler gösteriliyor.`} /> : null}

        {match ? (
          <GradientCard style={styles.hero}>
            <View style={styles.heroTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroOverline}>HAFTANIN MAÇI</Text>
                <Text style={styles.heroWeek}>{match.week_number}. Hafta</Text>
              </View>
              <Badge label={matchStatusLabel(match.status)} tone={matchStatusTone(match.status)} />
            </View>

            <View style={styles.heroDateRow}>
              <Ionicons name="calendar-outline" size={15} color={colors.gold} />
              <Text style={styles.heroDate}>{formatDateTimeTR(match.match_date)}</Text>
            </View>

            <View style={styles.teamsRow}>
              <View style={styles.teamCol}>
                <View style={styles.teamCrest}>
                  <Ionicons name="shield-outline" size={24} color={colors.gold} />
                </View>
                <Text style={styles.teamName} numberOfLines={2}>{match.team_a.name}</Text>
              </View>

              <View style={styles.scoreCol}>
                {match.team_a.score !== null && match.team_b.score !== null ? (
                  <Text style={styles.scoreText}>
                    {match.team_a.score} <Text style={styles.scoreDash}>-</Text> {match.team_b.score}
                  </Text>
                ) : (
                  <Text style={styles.vsText}>VS</Text>
                )}
                <Text style={styles.helsinkiNote}>Helsinki saati</Text>
              </View>

              <View style={styles.teamCol}>
                <View style={styles.teamCrest}>
                  <Ionicons name="shield-outline" size={24} color={colors.gold} />
                </View>
                <Text style={styles.teamName} numberOfLines={2}>{match.team_b.name}</Text>
              </View>
            </View>

            {match.notes ? <Text style={styles.matchNotes}>{match.notes}</Text> : null}

            <View style={styles.heroDivider} />

            {canEdit ? (
              <>
                <Text style={styles.countdownLabel}>KADRO KİLİDİNE KALAN SÜRE</Text>
                <Countdown
                  deadline={match.roster_deadline}
                  serverTimeIso={data.server_time}
                  onExpire={() => refresh().catch(() => undefined)}
                />
                <View style={styles.deadlineRow}>
                  <Ionicons name="lock-closed-outline" size={13} color={colors.muted} />
                  <Text style={styles.deadlineText}>{formatDeadlineTR(match.roster_deadline)}</Text>
                </View>
                <Button title={teamCtaLabel(teamStatus)} icon="shirt-outline" onPress={openTeam} style={{ marginTop: spacing.md }} />
              </>
            ) : null}

            {match.status === 'rosters_locked' ? (
              <>
                <Text style={styles.heroMessage}>Kadrolar kilitlendi. Artık rakiplerinin seçimlerini görebilirsin.</Text>
                <View style={styles.actionRow}>
                  <Button title="Kadronu Gör" icon="shirt-outline" variant="secondary" onPress={openTeam} style={{ flex: 1 }} />
                  <Button title="Tüm Kadrolar" icon="people-outline" onPress={() => router.push({ pathname: '/kadrolar', params: { matchId: match.id } })} style={{ flex: 1 }} />
                </View>
              </>
            ) : null}

            {match.status === 'in_progress' ? (
              <>
                <Text style={styles.heroMessage}>Maç devam ediyor. Resmi sonuçlar yönetici onayından sonra yayınlanacak.</Text>
                <Button title="Kadronu Gör" icon="shirt-outline" variant="secondary" onPress={openTeam} style={{ marginTop: spacing.sm }} />
              </>
            ) : null}

            {match.status === 'stats_pending' ? (
              <>
                <Text style={styles.heroMessage}>Maç oynandı, resmi istatistikler bekleniyor. Puanlar onaydan sonra hesaplanacak.</Text>
                <Button title="Kadronu Gör" icon="shirt-outline" variant="secondary" onPress={openTeam} style={{ marginTop: spacing.sm }} />
              </>
            ) : null}

            {match.status === 'pending_approval' ? (
              <>
                <Text style={styles.heroMessage}>İstatistikler onay bekliyor. Sonuçlar çok yakında açıklanacak.</Text>
                <Button title="Kadronu Gör" icon="shirt-outline" variant="secondary" onPress={openTeam} style={{ marginTop: spacing.sm }} />
              </>
            ) : null}

            {match.status === 'completed' ? (
              <>
                <Text style={styles.heroMessage}>Maç tamamlandı. Haftanın fantasy puanları açıklandı.</Text>
                <View style={styles.actionRow}>
                  {weekly ? (
                    <Button
                      title="Puan Detayım"
                      icon="receipt-outline"
                      onPress={() => router.push({ pathname: '/puan-detayi', params: { matchId: match.id } })}
                      style={{ flex: 1 }}
                    />
                  ) : null}
                  <Button
                    title="Tüm Kadrolar"
                    icon="people-outline"
                    variant={weekly ? 'secondary' : 'primary'}
                    onPress={() => router.push({ pathname: '/kadrolar', params: { matchId: match.id } })}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}

            {match.status === 'postponed' || match.status === 'cancelled' ? (
              <>
                <Text style={styles.heroMessage}>
                  {match.status === 'cancelled'
                    ? 'Bu maç iptal edildi. Bu hafta için fantasy puanı verilmeyecek.'
                    : 'Bu maç ertelendi. Yeni maç bilgisi yönetici tarafından duyurulacak.'}
                </Text>
                <Button title="Kadronu Gör" icon="shirt-outline" variant="secondary" onPress={openTeam} style={{ marginTop: spacing.sm }} />
              </>
            ) : null}
          </GradientCard>
        ) : (
          <Card style={{ marginBottom: spacing.md }}>
            <EmptyState
              icon="calendar-outline"
              title="Henüz maç oluşturulmadı"
              message="Yönetici yeni haftanın maçını oluşturduğunda burada maç bilgileri, kadro kilidi ve görevlerin görünecek."
            />
          </Card>
        )}

        <View style={styles.statRow}>
          <StatTile
            label="Haftalık Puan"
            value={weekly ? formatPoints(weekly.points) : '—'}
            hint={weekly ? `${weekly.rank}. sıra` : 'Henüz açıklanmadı'}
            tone="green"
            icon="flash-outline"
          />
          <StatTile
            label="Sezon Toplamı"
            value={season ? formatPoints(season.points) : '—'}
            hint={season ? `${season.matches_scored} maç` : 'İlk maç bekleniyor'}
            tone="gold"
            icon="trophy-outline"
          />
          <StatTile
            label="Sezon Sırası"
            value={season ? `${season.rank}.` : '—'}
            hint={season ? 'Genel sıralama' : 'Henüz yok'}
            tone="info"
            icon="podium-outline"
          />
        </View>

        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={styles.teamIcon}>
              <Ionicons name="shirt-outline" size={22} color={colors.gold} />
            </View>
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={type.label}>KADRO DURUMUN</Text>
              <Text style={[type.h3, { marginTop: 2 }]}>{teamStatusLabel(teamStatus)}</Text>
              <Text style={type.small}>
                {teamStatus === 'none'
                  ? 'Bu hafta için henüz kadro oluşturmadın.'
                  : `${data.my_team.pick_count}/7 futbolcu seçildi${teamStatus === 'submitted' || teamStatus === 'locked' ? '' : ' · Kaptan seçimi kadro tamamlanırken doğrulanır.'}`}
              </Text>
            </View>
            <Badge label={`${data.my_team.pick_count}/7`} tone={teamStatusTone(teamStatus)} />
          </View>
          <View style={{ marginTop: spacing.sm }}>
            <ProgressBar value={Math.min(7, data.my_team.pick_count)} max={7} />
          </View>
          {squadPlayers.length > 0 ? (
            <View style={{ marginTop: spacing.md }}>
              <Pitch
                players={squadPlayers}
                captainId={data.captainPlayerId ?? null}
                editable={false}
                captainEditable={canEdit && !captainBusy}
                onRemove={() => undefined}
                onCaptain={changeCaptain}
                onOpen={(playerId) => router.push({ pathname: '/oyuncular/[id]', params: { id: playerId } })}
                scores={match?.status === 'completed' ? data.squadPoints : undefined}
                emptyMessage="Kadronu oluşturmak için Takımım ekranına git."
              />
              {canEdit ? (
                <Text style={[type.small, { marginTop: spacing.xs, textAlign: 'center' }]}>
                  {captainBusy ? 'Kaptan kaydediliyor...' : 'Kaptanı değiştirmek için sahadaki yıldıza dokun.'}
                </Text>
              ) : null}
            </View>
          ) : null}
          {teamStatus === 'incomplete' && matchLocked ? (
            <Text style={[type.small, { color: colors.danger, marginTop: spacing.xs }]}>
              Kadron eksik kaldığı için bu hafta fantasy puanı kazanamazsın.
            </Text>
          ) : null}
          {canEdit && match ? (
            <Button
              title={teamStatus === 'none' ? 'Hemen Kadro Oluştur' : teamStatus === 'submitted' ? 'Kadromu Görüntüle' : 'Kadromu Tamamla'}
              variant="ghost"
              icon="arrow-forward-outline"
              onPress={openTeam}
              style={{ marginTop: spacing.xs, alignItems: 'flex-start', paddingHorizontal: 0 }}
            />
          ) : null}
          {match?.status === 'completed' && teamStatus !== 'none' ? (
            <Button
              title="Puan Detayım"
              icon="receipt-outline"
              variant="secondary"
              onPress={() => router.push({ pathname: '/puan-detayi', params: { matchId: match.id } })}
              style={{ marginTop: spacing.xs }}
            />
          ) : null}
        </Card>

        <Card style={{ marginBottom: spacing.md }}>
          <SectionTitle title="Haftanın En Yüksek Puanı" subtitle={highest ? `${highest.week_number}. hafta · En iyi fantasy yöneticisi` : 'Haftalık zirve'} />
          {highest ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Avatar name={highest.manager_name} uri={highest.avatar_url} size={46} highlight={highest.user_id === data.profile.id} />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={type.h3}>{highest.manager_name}{highest.user_id === data.profile.id ? ' (Sen)' : ''}</Text>
                <Text style={type.small}>{highest.match_id === match?.id ? 'Bu haftanın lideri' : 'Son tamamlanan haftanın lideri'}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[type.statistic, { fontSize: 23, lineHeight: 28 }]}>{formatPoints(highest.fantasy_points)}</Text>
                <Text style={type.small}>puan</Text>
              </View>
            </View>
          ) : (
            <Text style={type.bodyMuted}>Bu haftanın sonuçları henüz açıklanmadı. İlk maç onaylandığında haftanın zirvesi burada görünecek.</Text>
          )}
        </Card>

        <Card style={{ marginBottom: spacing.md }}>
          <SectionTitle
            title="Sezon Sıralaması · İlk Beş"
            subtitle={data.season?.name ?? 'Aktif sezon'}
            actionLabel="Tüm Sıralama"
            onAction={() => router.push({ pathname: '/(tabs)/puan-durumu', params: { tab: 'season' } })}
          />
          {data.top_five.length === 0 ? (
            <EmptyState icon="podium-outline" title="Sezon sıralaması henüz oluşmadı" message="İlk maç onaylandığında ilk beş burada listelenecek." />
          ) : (
            data.top_five.map((row, index) => {
              const isMe = row.user_id === data.profile.id;
              return (
                <View key={row.user_id} style={[styles.rankRow, index < data.top_five.length - 1 && styles.rankRowBorder, isMe && styles.rankRowMe]}>
                  <View style={[styles.rankBadge, row.rank === 1 && { backgroundColor: colors.gold, borderColor: colors.gold }]}>
                    <Text style={[styles.rankNumber, row.rank === 1 && { color: colors.bgDeep }]}>{row.rank}</Text>
                  </View>
                  <Avatar name={row.manager_name} uri={row.avatar_url} size={36} highlight={isMe} />
                  <View style={{ flex: 1, marginLeft: spacing.sm }}>
                    <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>
                      {row.manager_name}{isMe ? ' (Sen)' : ''}
                    </Text>
                    <Text style={type.small}>{row.matches_scored} maçta puan</Text>
                  </View>
                  <Text style={[type.h3, { color: colors.gold }]}>{formatPoints(row.total_points)}<Text style={type.small}> puan</Text></Text>
                </View>
              );
            })
          )}
        </Card>

        <Card style={{ marginBottom: spacing.md }}>
          <SectionTitle title="Son Açıklanan Sonuçlar" actionLabel="Maç Merkezi" onAction={openMatch} />
          {data.recent_results.length === 0 ? (
            <Text style={type.bodyMuted}>Henüz tamamlanan maç yok. İlk maç onaylandığında sonuçlar burada görünecek.</Text>
          ) : (
            data.recent_results.map((result, index) => (
              <View
                key={result.match_id}
                style={[styles.resultRow, index < data.recent_results.length - 1 && styles.rankRowBorder]}
              >
                <View style={styles.resultWeek}>
                  <Text style={styles.resultWeekNumber}>{result.week_number}</Text>
                  <Text style={styles.resultWeekLabel}>HAFTA</Text>
                </View>
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={[type.body, { fontFamily: font.bodyMedium, fontWeight: '700' }]} numberOfLines={1}>
                    {result.team_a_name} <Text style={{ color: colors.gold }}>{result.team_a_score} - {result.team_b_score}</Text> {result.team_b_name}
                  </Text>
                  <Text style={type.small}>{formatDateTR(result.match_date)}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', marginLeft: spacing.xs }}>
                  <Text style={[type.small, { color: colors.muted }]}>Senin puanın</Text>
                  <Text style={[type.h3, { color: result.my_points > 0 ? colors.green : colors.muted }]}>{formatPoints(result.my_points)}</Text>
                </View>
              </View>
            ))
          )}
        </Card>

        <Text style={styles.footerTagline}>Bir Takım. Yedi Seçim. Tek Şampiyon.</Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  hero: { padding: spacing.md, marginBottom: spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start' },
  heroOverline: { ...type.label, color: colors.gold },
  heroWeek: { ...type.h1, marginTop: 3, fontSize: 25 },
  heroDateRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs, gap: 6 },
  heroDate: { ...type.small, color: colors.muted },
  teamsRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md, marginBottom: spacing.xs },
  teamCol: { flex: 1, alignItems: 'center' },
  teamCrest: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(7,16,11,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  teamName: { ...type.h3, textAlign: 'center', fontSize: 14.5, lineHeight: 19 },
  scoreCol: { alignItems: 'center', paddingHorizontal: spacing.xs, minWidth: 86 },
  scoreText: { fontFamily: font.displayBold, fontSize: 36, lineHeight: 42, color: colors.text },
  scoreDash: { color: colors.gold, fontSize: 26 },
  vsText: { fontFamily: font.displayBold, fontSize: 28, color: colors.gold, letterSpacing: 1 },
  helsinkiNote: { ...type.small, fontSize: 11, marginTop: 1 },
  matchNotes: {
    ...type.small,
    color: colors.muted,
    backgroundColor: 'rgba(7,16,11,0.45)',
    borderRadius: radius.sm,
    padding: spacing.xs,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  heroDivider: { height: 1, backgroundColor: 'rgba(216,180,90,0.22)', marginVertical: spacing.sm },
  countdownLabel: { ...type.label, marginBottom: spacing.xs, color: colors.muted },
  deadlineRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs, gap: 5 },
  deadlineText: { ...type.small, flex: 1 },
  heroMessage: { ...type.body, color: colors.text, lineHeight: 21 },
  actionRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  statRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  teamIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs, paddingHorizontal: 4, borderRadius: radius.sm },
  rankRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  rankRowMe: { backgroundColor: 'rgba(216,180,90,0.08)' },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  rankNumber: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 12, color: colors.text },
  resultRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs },
  resultWeek: {
    width: 42,
    height: 42,
    borderRadius: radius.sm,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultWeekNumber: { fontFamily: font.displayBold, fontSize: 17, lineHeight: 19, color: colors.gold },
  resultWeekLabel: { fontFamily: font.bodyMedium, fontSize: 9.5, letterSpacing: 0.7, color: colors.muted },
  footerTagline: { ...type.small, textAlign: 'center', color: colors.dim, marginTop: spacing.sm, fontStyle: 'italic' },
});
