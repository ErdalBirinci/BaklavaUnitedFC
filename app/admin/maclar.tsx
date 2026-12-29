import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useRouter } from 'expo-router';
import { formatInTimeZone } from 'date-fns-tz';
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
  SelectField,
  SheetModal,
  StackHeader,
} from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { APP_TIMEZONE, dateToHelsinkiInputs, formatTrDateInput, helsinkiDateTimeToDate, isFridayInHelsinki } from '@/lib/dates';
import { deadlineForMatchDate, formatDateTimeTR, formatDeadlineTR, matchStatusLabel, matchStatusTone } from '@/lib/format';
import { colors, spacing, type } from '@/lib/theme';
import type { Match, MatchStatus, Season } from '@/lib/types';

interface MatchesAdminData {
  matches: Match[];
  seasons: Season[];
}

async function loadMatchesAdmin(): Promise<MatchesAdminData> {
  const processed = await supabase.rpc('process_roster_deadlines');
  if (processed.error) throw processed.error;
  const [matchesRes, seasonsRes] = await Promise.all([
    supabase.from('matches').select('*, match_teams(*)').order('match_date', { ascending: false }),
    supabase.from('seasons').select('*').order('starts_on', { ascending: false }),
  ]);
  if (matchesRes.error) throw matchesRes.error;
  if (seasonsRes.error) throw seasonsRes.error;
  return { matches: (matchesRes.data ?? []) as Match[], seasons: (seasonsRes.data ?? []) as Season[] };
}

function nextFridayInputs(): { date: string; time: string } {
  const now = Date.now();
  for (let i = 1; i <= 8; i += 1) {
    const candidate = new Date(now + i * 86400000);
    if (isFridayInHelsinki(candidate)) {
      return { date: formatTrDateInput(formatInTimeZone(candidate, APP_TIMEZONE, 'yyyy-MM-dd')), time: '21:00' };
    }
  }
  return dateToHelsinkiInputs(new Date(now + 7 * 86400000));
}

type FormMode = 'create' | 'edit';

export default function AdminMatchesScreen() {
  const router = useRouter();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<MatchesAdminData>('admin-matches', loadMatchesAdmin);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>('create');
  const [editingMatch, setEditingMatch] = useState<Match | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const [week, setWeek] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [timeInput, setTimeInput] = useState('');
  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [notes, setNotes] = useState('');

  const [reasonModal, setReasonModal] = useState<{ match: Match; target: 'postponed' | 'cancelled' } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [reasonBusy, setReasonBusy] = useState(false);

  const [reopenModal, setReopenModal] = useState<Match | null>(null);
  const [reopenDate, setReopenDate] = useState('');
  const [reopenTime, setReopenTime] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopenBusy, setReopenBusy] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  const activeSeason = useMemo(() => data?.seasons.find((season) => season.is_active) ?? null, [data?.seasons]);
  const seasonOptions = useMemo(
    () =>
      (data?.seasons ?? []).map((season) => ({
        label: season.name,
        value: season.id,
        description: season.is_active ? 'Aktif sezon' : `${season.starts_on} - ${season.ends_on}`,
      })),
    [data?.seasons],
  );

  const openCreate = () => {
    const defaults = nextFridayInputs();
    const targetSeason = activeSeason ?? data?.seasons[0] ?? null;
    setFormMode('create');
    setEditingMatch(null);
    setSeasonId(targetSeason?.id ?? null);
    const seasonMatches = (data?.matches ?? []).filter((match) => match.season_id === targetSeason?.id);
    const maxWeek = seasonMatches.reduce((max, match) => Math.max(max, match.week_number), 0);
    setWeek(String(maxWeek + 1));
    setDateInput(defaults.date);
    setTimeInput(defaults.time);
    setTeamA('');
    setTeamB('');
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (match: Match) => {
    const inputs = dateToHelsinkiInputs(match.match_date);
    const teams = match.match_teams ?? [];
    setFormMode('edit');
    setEditingMatch(match);
    setSeasonId(match.season_id);
    setWeek(String(match.week_number));
    setDateInput(inputs.date);
    setTimeInput(inputs.time);
    setTeamA(teams.find((team) => team.side === 'A')?.name ?? '');
    setTeamB(teams.find((team) => team.side === 'B')?.name ?? '');
    setNotes(match.notes ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const previewDate = useMemo(() => helsinkiDateTimeToDate(dateInput, timeInput), [dateInput, timeInput]);
  const previewDeadline = previewDate && isFridayInHelsinki(previewDate) ? deadlineForMatchDate(previewDate.toISOString()) : null;

  const submitForm = async () => {
    setFormError(null);
    if (!seasonId) {
      setFormError('Önce bir sezon oluşturun.');
      return;
    }
    const weekNumber = Number(week.trim());
    if (!/^\d{1,2}$/.test(week.trim()) || weekNumber < 1 || weekNumber > 99) {
      setFormError('Hafta numarası 1 ile 99 arasında bir tam sayı olmalıdır.');
      return;
    }
    const matchDate = helsinkiDateTimeToDate(dateInput, timeInput);
    if (!matchDate) {
      setFormError('Maç tarihini GG.AA.YYYY ve saati SS:DD biçiminde girin (Helsinki saati).');
      return;
    }
    if (!isFridayInHelsinki(matchDate)) {
      setFormError('Maç günü Cuma olmalıdır (Helsinki saati). Lütfen bir Cuma tarihi girin.');
      return;
    }
    const matchTime = formatInTimeZone(matchDate, APP_TIMEZONE, 'HH:mm');
    if (matchTime < '21:00' || matchTime > '22:00') {
      setFormError('Maç saati Cuma günü 21.00-22.00 arasında olmalıdır (Helsinki saati).');
      return;
    }
    if (matchDate.getTime() <= Date.now()) {
      setFormError('Maç tarihi gelecekte olmalıdır.');
      return;
    }
    if (teamA.trim().length < 1 || teamB.trim().length < 1) {
      setFormError('İki takım adı da girilmelidir.');
      return;
    }
    if (teamA.trim().toLocaleLowerCase('tr-TR') === teamB.trim().toLocaleLowerCase('tr-TR')) {
      setFormError('Takım adları birbirinden farklı olmalıdır.');
      return;
    }
    setFormBusy(true);
    try {
      if (formMode === 'create') {
        const { error: rpcError } = await supabase.rpc('admin_create_match', {
          p_season_id: seasonId,
          p_week_number: weekNumber,
          p_match_date: matchDate.toISOString(),
          p_team_a_name: teamA.trim(),
          p_team_b_name: teamB.trim(),
          p_notes: notes.trim() || null,
        });
        if (rpcError) throw rpcError;
      } else if (editingMatch) {
        const { error: rpcError } = await supabase.rpc('admin_update_match', {
          p_match_id: editingMatch.id,
          p_week_number: weekNumber,
          p_match_date: matchDate.toISOString(),
          p_team_a_name: teamA.trim(),
          p_team_b_name: teamB.trim(),
          p_notes: notes.trim() || null,
        });
        if (rpcError) throw rpcError;
      }
      setFormOpen(false);
      await refresh();
      Alert.alert(
        formMode === 'create' ? 'Maç Oluşturuldu' : 'Maç Güncellendi',
        formMode === 'create'
          ? 'Yeni haftanın maçı oluşturuldu. Tüm aktif üyelere “Yeni haftanın maçı oluşturuldu” bildirimi gönderildi.'
          : 'Maç bilgileri güncellendi ve kadro kilit saati yeni maç tarihine göre yeniden hesaplandı.',
      );
    } catch (err) {
      setFormError(getErrorMessage(err, 'Maç kaydedilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setFormBusy(false);
    }
  };

  const changeStatus = (match: Match, target: MatchStatus) => {
    const labels: Record<string, string> = {
      in_progress: 'Maçı Başlat',
      stats_pending: 'İstatistik Bekleniyor Durumuna Al',
    };
    Alert.alert(labels[target] ?? 'Durumu Değiştir', `${match.week_number}. hafta maçı "${matchStatusLabel(target)}" durumuna alınsın mı?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Onayla',
        onPress: async () => {
          setStatusBusyId(match.id);
          try {
            const { error: rpcError } = await supabase.rpc('admin_set_match_status', {
              p_match_id: match.id,
              p_status: target,
              p_reason: null,
            });
            if (rpcError) throw rpcError;
            await refresh();
          } catch (err) {
            Alert.alert('Durum Değiştirilemedi', getErrorMessage(err));
          } finally {
            setStatusBusyId(null);
          }
        },
      },
    ]);
  };

  const openReasonModal = (match: Match, target: 'postponed' | 'cancelled') => {
    setReasonText('');
    setReasonError(null);
    setReasonModal({ match, target });
  };

  const submitReason = async () => {
    if (!reasonModal) return;
    setReasonError(null);
    const reason = reasonText.trim();
    if (reason.length < 3) {
      setReasonError('Erteleme veya iptal için kısa bir açıklama girin (en az 3 karakter).');
      return;
    }
    setReasonBusy(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_set_match_status', {
        p_match_id: reasonModal.match.id,
        p_status: reasonModal.target,
        p_reason: reason,
      });
      if (rpcError) throw rpcError;
      setReasonModal(null);
      await refresh();
    } catch (err) {
      setReasonError(getErrorMessage(err, 'Maç durumu değiştirilemedi. Lütfen tekrar deneyin.'));
    } finally {
      setReasonBusy(false);
    }
  };

  const openReopen = (match: Match) => {
    const base = new Date(Math.min(new Date(match.match_date).getTime() - 30 * 60000, Date.now() + 24 * 3600000));
    const inputs = dateToHelsinkiInputs(base);
    setReopenModal(match);
    setReopenDate(inputs.date);
    setReopenTime(inputs.time);
    setReopenReason('');
    setReopenError(null);
  };

  const submitReopen = async () => {
    if (!reopenModal) return;
    setReopenError(null);
    const deadline = helsinkiDateTimeToDate(reopenDate, reopenTime);
    if (!deadline) {
      setReopenError('Yeni kadro son tarihini GG.AA.YYYY ve SS:DD biçiminde girin (Helsinki saati).');
      return;
    }
    if (deadline.getTime() <= Date.now()) {
      setReopenError('Yeni kadro son tarihi gelecekte olmalıdır.');
      return;
    }
    if (deadline.getTime() > new Date(reopenModal.match_date).getTime()) {
      setReopenError('Yeni kadro son tarihi maç başlangıcından sonra olamaz.');
      return;
    }
    if (reopenReason.trim().length < 10) {
      setReopenError('İstisnai açma için en az 10 karakterlik bir gerekçe girin.');
      return;
    }
    setReopenBusy(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_reopen_roster', {
        p_match_id: reopenModal.id,
        p_new_deadline: deadline.toISOString(),
        p_reason: reopenReason.trim(),
      });
      if (rpcError) throw rpcError;
      setReopenModal(null);
      await refresh();
      Alert.alert('Kadro Penceresi Açıldı', 'Yeni son tarih kaydedildi, gerekçe işlem geçmişine yazıldı ve tüm üyelere bildirim gönderildi.');
    } catch (err) {
      setReopenError(getErrorMessage(err, 'Kadro penceresi açılamadı. Lütfen tekrar deneyin.'));
    } finally {
      setReopenBusy(false);
    }
  };

  const header = <StackHeader title="Haftalık Maçlar" subtitle="Maç oluştur, durumları yönet" fallback="/admin" />;
  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Maçlar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Maçlar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
      </Screen>
    );
  }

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

        {!activeSeason ? (
          <Notice
            tone="warning"
            icon="flag-outline"
            title="Aktif sezon yok"
            message="Maç oluşturmadan önce Sezon Yönetimi bölümünden bir sezon oluşturup aktif sezon olarak seçin."
            actionLabel="Sezon Yönetimine Git"
            onAction={() => router.push('/admin/sezon')}
          />
        ) : (
          <Notice
            tone="info"
            icon="calendar-outline"
            message="Maçlar Cuma akşamı 21.00-22.00 arasında (Helsinki saati) oynanır. Kadro son tarihi her maç için Cuma gününden önceki Perşembe 15:00 (Helsinki) olarak otomatik hesaplanır; yaz saati geçişleri dahil edilir."
          />
        )}

        <Button title="Yeni Maç Oluştur" icon="add-circle-outline" onPress={openCreate} disabled={data.seasons.length === 0} style={{ marginBottom: spacing.sm }} />

        {data.matches.length === 0 ? (
          <EmptyState icon="football-outline" title="Henüz maç yok" message="İlk Cuma maçını oluşturmak için “Yeni Maç Oluştur” düğmesine dokun. Maç oluşturulduğunda tüm üyelere bildirim gider." />
        ) : (
          data.matches.map((match) => {
            const teams = match.match_teams ?? [];
            const teamA = teams.find((team) => team.side === 'A');
            const teamB = teams.find((team) => team.side === 'B');
            const deadlinePassed = new Date(match.roster_deadline).getTime() <= Date.now();
            const busy = statusBusyId === match.id;
            const canEdit = match.status === 'scheduled' && !deadlinePassed;
            return (
              <Card key={match.id} style={{ marginBottom: spacing.sm }} padding={spacing.sm}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
                  <Badge label={`${match.week_number}. Hafta`} tone="gold" />
                  <View style={{ flex: 1 }} />
                  <Badge label={matchStatusLabel(match.status)} tone={matchStatusTone(match.status)} />
                </View>
                <Text style={styles.matchName} numberOfLines={1}>
                  {teamA?.name ?? 'Takım A'} <Text style={{ color: colors.gold }}>{teamA?.score ?? '—'} - {teamB?.score ?? '—'}</Text> {teamB?.name ?? 'Takım B'}
                </Text>
                <Text style={[type.small, { marginTop: 3 }]}>Maç: {formatDateTimeTR(match.match_date)}</Text>
                <Text style={type.small}>Kadro son tarihi: {formatDeadlineTR(match.roster_deadline)}</Text>
                {match.notes ? <Text style={[type.small, { marginTop: 3, color: colors.goldSoft }]}>Not: {match.notes}</Text> : null}
                {match.approval_note ? <Text style={[type.small, { marginTop: 3 }]}>Onay notu: {match.approval_note}</Text> : null}

                <View style={styles.actions}>
                  {canEdit ? <Button title="Düzenle" icon="create-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => openEdit(match)} /> : null}
                  {['scheduled', 'rosters_locked'].includes(match.status) ? (
                    <Button title="Kadroyu Yeniden Aç" icon="lock-open-outline" variant="goldOutline" size="sm" fullWidth={false} onPress={() => openReopen(match)} />
                  ) : null}
                  {match.status === 'rosters_locked' ? (
                    <Button title="Maçı Başlat" icon="play-outline" size="sm" fullWidth={false} onPress={() => changeStatus(match, 'in_progress')} loading={busy} disabled={busy} />
                  ) : null}
                  {['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed'].includes(match.status) ? (
                    <Button title="Resmi Kadro & Skor" icon="clipboard-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/admin/resmi-kadrolar', params: { matchId: match.id } })} />
                  ) : null}
                  {['rosters_locked', 'in_progress', 'stats_pending'].includes(match.status) ? (
                    <>
                      <Button title="Canlı Takip" icon="pulse-outline" variant="goldOutline" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/admin/canli-mac', params: { matchId: match.id } })} />
                      <Button title="İstatistik Gir" icon="create-outline" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/admin/istatistik', params: { matchId: match.id } })} />
                      {match.status !== 'stats_pending' ? (
                        <Button title="İstatistik Bekleniyor" icon="hourglass-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => changeStatus(match, 'stats_pending')} loading={busy} disabled={busy} />
                      ) : null}
                    </>
                  ) : null}
                  {match.status === 'pending_approval' ? (
                    <Button title="Maç Onayına Git" icon="checkmark-done-outline" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/admin/onay', params: { matchId: match.id } })} />
                  ) : null}
                  {['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'completed'].includes(match.status) ? (
                    <Button title="Kadroları Gör" icon="people-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/admin/kadrolar', params: { matchId: match.id } })} />
                  ) : null}
                  {match.status === 'completed' ? (
                    <>
                      <Button title="Puanlama" icon="calculator-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/admin/puanlama', params: { matchId: match.id } })} />
                      <Button title="Sonuçları Gör" icon="trophy-outline" variant="goldOutline" size="sm" fullWidth={false} onPress={() => router.push({ pathname: '/(tabs)/mac-merkezi', params: { matchId: match.id } })} />
                    </>
                  ) : null}
                  {['scheduled', 'rosters_locked', 'in_progress', 'stats_pending'].includes(match.status) ? (
                    <Button title="Ertele" icon="pause-circle-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => openReasonModal(match, 'postponed')} />
                  ) : null}
                  {['scheduled', 'rosters_locked', 'in_progress', 'stats_pending', 'pending_approval', 'postponed'].includes(match.status) ? (
                    <Button title="İptal Et" icon="close-circle-outline" variant="danger" size="sm" fullWidth={false} onPress={() => openReasonModal(match, 'cancelled')} />
                  ) : null}
                </View>
                {match.status === 'scheduled' && deadlinePassed ? (
                  <Text style={[type.small, { marginTop: spacing.xs }]}>Kadro son tarihi geçti. Kilidin uygulanması için ekranı yenile veya durum işlemi yap.</Text>
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>

      <SheetModal
        visible={formOpen}
        title={formMode === 'create' ? 'Yeni Maç Oluştur' : 'Maçı Düzenle'}
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button title={formMode === 'create' ? 'Maçı Oluştur' : 'Değişiklikleri Kaydet'} icon="save-outline" onPress={submitForm} loading={formBusy} disabled={formBusy} />
            <Button title="Vazgeç" variant="ghost" onPress={() => setFormOpen(false)} disabled={formBusy} style={{ marginTop: spacing.xs }} />
          </>
        }
      >
        {formError ? <Notice tone="danger" icon="alert-circle-outline" message={formError} /> : null}
        <SelectField label="Sezon" value={seasonId} options={seasonOptions} onChange={setSeasonId} disabled={formMode === 'edit'} helper={formMode === 'edit' ? 'Maçın sezonu sonradan değiştirilemez.' : undefined} />
        <Input label="Hafta Numarası" value={week} onChangeText={(value) => setWeek(value.replace(/[^0-9]/g, ''))} placeholder="1" keyboardType="number-pad" maxLength={2} icon="podium-outline" />
        <Input label="Maç Tarihi (GG.AA.YYYY)" value={dateInput} onChangeText={setDateInput} placeholder="Örn. 08.01.2027" keyboardType="numbers-and-punctuation" icon="calendar-outline" helper="Helsinki saatiyle bir Cuma günü." maxLength={10} />
        <Input label="Maç Saati (SS:DD)" value={timeInput} onChangeText={setTimeInput} placeholder="21:00" keyboardType="numbers-and-punctuation" icon="time-outline" helper="Helsinki saati (24 saat). Maçlar Cuma 21.00-22.00 arasında oynanır." maxLength={5} />
        {previewDeadline ? (
          <Notice tone="info" icon="lock-closed-outline" title="Kadro kilidi" message={`Bu maç için kadro son tarihi: ${previewDeadline}. Bu andan itibaren kadrolar kilitlenir.`} />
        ) : dateInput || timeInput ? (
          <Notice tone="warning" icon="alert-circle-outline" message="Geçerli bir Cuma tarihi ve saat girildiğinde kadro kilidi saati burada görünecek." />
        ) : null}
        <Input label="Takım A" value={teamA} onChangeText={setTeamA} placeholder="Örn. Boğaziçi FK" autoCapitalize="words" maxLength={60} icon="shield-outline" />
        <Input label="Takım B" value={teamB} onChangeText={setTeamB} placeholder="Örn. Moda SK" autoCapitalize="words" maxLength={60} icon="shield-outline" />
        <Input label="Maç Notu (isteğe bağlı)" value={notes} onChangeText={setNotes} placeholder="Saha, saat veya diğer bilgiler" multiline numberOfLines={3} maxLength={1000} inputStyle={{ minHeight: 76, textAlignVertical: 'top' }} />
        {formMode === 'create' ? (
          <Text style={[type.small, { marginTop: spacing.xs }]}>Maç oluşturulduğunda tüm aktif üyelere “Yeni haftanın maçı oluşturuldu. Kadronu oluşturmaya başlayabilirsin.” bildirimi gönderilir.</Text>
        ) : (
          <Text style={[type.small, { marginTop: spacing.xs }]}>Yalnızca kadro penceresi açık maçlar düzenlenebilir. Kilit saati yeni maç tarihine göre otomatik yeniden hesaplanır ve işlem geçmişine kaydedilir.</Text>
        )}
      </SheetModal>

      <SheetModal
        visible={!!reasonModal}
        title={reasonModal?.target === 'postponed' ? 'Maçı Ertele' : 'Maçı İptal Et'}
        onClose={() => setReasonModal(null)}
        footer={
          <>
            <Button
              title={reasonModal?.target === 'postponed' ? 'Ertelemeyi Onayla' : 'İptali Onayla'}
              icon={reasonModal?.target === 'postponed' ? 'pause-circle-outline' : 'close-circle-outline'}
              variant="danger"
              onPress={submitReason}
              loading={reasonBusy}
              disabled={reasonBusy}
            />
            <Button title="Vazgeç" variant="ghost" onPress={() => setReasonModal(null)} disabled={reasonBusy} style={{ marginTop: spacing.xs }} />
          </>
        }
      >
        {reasonModal ? (
          <Text style={[type.bodyMuted, { marginBottom: spacing.sm }]}>
            {reasonModal.match.week_number}. hafta maçı: {reasonModal.target === 'cancelled' ? 'iptal edilen maçlar için fantasy puanı verilmez ve maç tamamlanmış sayılmaz.' : 'ertelenen maç için istatistik girişi ve onay yapılamaz. Daha sonra yeni bir hafta maçı oluşturabilirsin.'}
          </Text>
        ) : null}
        {reasonError ? <Notice tone="danger" icon="alert-circle-outline" message={reasonError} /> : null}
        <Input label="Açıklama (zorunlu)" value={reasonText} onChangeText={setReasonText} placeholder="Örn. Saha kullanılamadığı için maç ertelendi." multiline numberOfLines={3} maxLength={500} inputStyle={{ minHeight: 80, textAlignVertical: 'top' }} helper="Bu açıklama işlem geçmişine ve üyelere giden bildirime yazılır." />
      </SheetModal>

      <SheetModal
        visible={!!reopenModal}
        title="Kadro Penceresini Yeniden Aç"
        onClose={() => setReopenModal(null)}
        footer={
          <>
            <Button title="Kadroyu Yeniden Aç" icon="lock-open-outline" onPress={submitReopen} loading={reopenBusy} disabled={reopenBusy} />
            <Button title="Vazgeç" variant="ghost" onPress={() => setReopenModal(null)} disabled={reopenBusy} style={{ marginTop: spacing.xs }} />
          </>
        }
      >
        <Notice
          tone="warning"
          icon="warning-outline"
          title="İstisnai işlem"
          message="Kadro penceresini yeniden açmak istisnai bir durumdur. Mevcut kilitli kadrolar taslak durumuna döner ve tüm üyeler yeni son tarihe kadar kadrolarını değiştirebilir. İşlem gerekçesiyle birlikte işlem geçmişine kaydedilir."
        />
        {reopenModal ? (
          <Text style={[type.small, { marginTop: spacing.xs }]}>Maç: {reopenModal.week_number}. Hafta · Maç başlangıcı: {formatDateTimeTR(reopenModal.match_date)}</Text>
        ) : null}
        {reopenError ? <Notice tone="danger" icon="alert-circle-outline" message={reopenError} /> : null}
        <Input label="Yeni Kadro Son Tarihi (GG.AA.YYYY)" value={reopenDate} onChangeText={setReopenDate} placeholder="GG.AA.YYYY" keyboardType="numbers-and-punctuation" icon="calendar-outline" maxLength={10} />
        <Input label="Yeni Son Tarih Saati (SS:DD)" value={reopenTime} onChangeText={setReopenTime} placeholder="SS:DD" keyboardType="numbers-and-punctuation" icon="time-outline" helper="Helsinki saati (24 saat). Gelecekte ve maç başlangıcından önce olmalıdır." maxLength={5} />
        <Input label="Gerekçe (en az 10 karakter)" value={reopenReason} onChangeText={setReopenReason} placeholder="Örn. Veri girişi hatası nedeniyle bir üyeye ek süre verildi." multiline numberOfLines={3} maxLength={500} inputStyle={{ minHeight: 80, textAlignVertical: 'top' }} />
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  matchName: { ...type.h3, lineHeight: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
});
