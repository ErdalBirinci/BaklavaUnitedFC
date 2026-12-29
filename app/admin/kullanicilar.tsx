import React, { useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  Avatar,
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
  SectionTitle,
  SelectField,
  SheetModal,
  StackHeader,
} from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { isValidEmail } from '@/lib/validation';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Invitation, LoginCode, Player, Profile } from '@/lib/types';
import { formatShortDateTimeTR, invitationStatus, roleLabel } from '@/lib/format';

interface UsersData {
  profiles: Profile[];
  players: Player[];
  invitations: Invitation[];
  loginCodes: LoginCode[];
}

async function loadUsersData(): Promise<UsersData> {
  const [profilesRes, playersRes, invitationsRes, loginCodesRes] = await Promise.all([
    supabase.from('profiles').select('*').not('league_id', 'is', null),
    supabase.from('players').select('*').order('jersey_number'),
    supabase.from('invitations').select('*').order('created_at', { ascending: false }),
    supabase.from('login_codes').select('*').order('created_at', { ascending: true }),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  if (playersRes.error) throw playersRes.error;
  if (invitationsRes.error) throw invitationsRes.error;
  if (loginCodesRes.error) throw loginCodesRes.error;
  return {
    profiles: (profilesRes.data ?? []) as Profile[],
    players: (playersRes.data ?? []) as Player[],
    invitations: (invitationsRes.data ?? []) as Invitation[],
    loginCodes: (loginCodesRes.data ?? []) as LoginCode[],
  };
}

export default function AdminUsersScreen() {
  const { profile: me } = useAuth();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<UsersData>('admin-users', loadUsersData);
  const [tab, setTab] = useState<'members' | 'codes' | 'invitations'>('members');
  const [formOpen, setFormOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [codesBusy, setCodesBusy] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<{ code: string; email: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'manager' | 'admin'>('manager');
  const [inviteDays, setInviteDays] = useState('14');

  const playersById = useMemo(() => {
    const map: Record<string, Player> = {};
    for (const player of data?.players ?? []) map[player.id] = player;
    return map;
  }, [data?.players]);

  const codeByPlayerId = useMemo(() => {
    const map: Record<string, LoginCode> = {};
    for (const loginCode of data?.loginCodes ?? []) map[loginCode.player_id] = loginCode;
    return map;
  }, [data?.loginCodes]);

  const generateMissingCodes = async () => {
    setCodesBusy(true);
    try {
      const { error: rpcError } = await supabase.rpc('admin_generate_login_codes');
      if (rpcError) throw rpcError;
      await refresh();
    } catch (err) {
      Alert.alert('Kodlar Oluşturulamadı', getErrorMessage(err));
    } finally {
      setCodesBusy(false);
    }
  };

  const members = useMemo(
    () =>
      [...(data?.profiles ?? [])]
        .filter((profile) => profile.role === 'manager' || profile.role === 'admin')
        .sort((a, b) => (a.role === b.role ? a.full_name.localeCompare(b.full_name, 'tr') : a.role === 'admin' ? -1 : 1)),
    [data?.profiles],
  );

  const pendingInvites = useMemo(() => (data?.invitations ?? []).filter((inv) => invitationStatus(inv).key === 'pending'), [data?.invitations]);

  const eligiblePlayers = useMemo(() => {
    const linkedPlayerIds = new Set((data?.profiles ?? []).map((profile) => profile.player_id).filter(Boolean));
    const pendingPlayerIds = new Set(pendingInvites.map((inv) => inv.player_id));
    return (data?.players ?? []).filter((player) => player.is_active && !linkedPlayerIds.has(player.id) && !pendingPlayerIds.has(player.id));
  }, [data?.profiles, data?.players, pendingInvites]);

  const playerOptions = useMemo(
    () => eligiblePlayers.map((player) => ({ label: `${player.jersey_number ? `#${player.jersey_number} · ` : ''}${player.full_name}`, value: player.id, description: player.position })),
    [eligiblePlayers],
  );

  const openInviteForm = () => {
    setFormError(null);
    setSelectedPlayerId(eligiblePlayers[0]?.id ?? null);
    setInviteEmail('');
    setInviteRole('manager');
    setInviteDays('14');
    setFormOpen(true);
  };

  const createInvitation = async () => {
    setFormError(null);
    if (!selectedPlayerId) {
      setFormError('Davet oluşturmak için uygun bir futbolcu seçin. Uygun futbolcu yoksa önce yeni futbolcu ekleyin veya bekleyen bir daveti iptal edin.');
      return;
    }
    if (!isValidEmail(inviteEmail)) {
      setFormError('Geçerli bir e-posta adresi girin.');
      return;
    }
    setFormBusy(true);
    try {
      const { data: result, error: rpcError } = await supabase.rpc('admin_create_invitation', {
        p_player_id: selectedPlayerId,
        p_email: inviteEmail.trim().toLowerCase(),
        p_role: inviteRole,
        p_expires_in_days: Number(inviteDays),
      });
      if (rpcError) throw rpcError;
      const created = result as { code: string; email: string };
      setCreatedInvite({ code: created.code, email: created.email });
      setFormOpen(false);
      setTab('invitations');
      await refresh();
    } catch (err) {
      setFormError(getErrorMessage(err, 'Davet oluşturulamadı. Lütfen tekrar deneyin.'));
    } finally {
      setFormBusy(false);
    }
  };

  const copyCode = async (code: string) => {
    await Clipboard.setStringAsync(code);
    Alert.alert('Kopyalandı', 'Giriş kodu panoya kopyalandı. Kodu kullanıcıya iletebilirsin.');
  };

  const changeRole = (target: Profile) => {
    const nextRole = target.role === 'admin' ? 'manager' : 'admin';
    Alert.alert(
      'Rolü Değiştir',
      `${target.full_name} kullanıcısının rolü "${roleLabel(nextRole)}" olarak değiştirilsin mi?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Değiştir',
          onPress: async () => {
            setBusyId(target.id);
            try {
              const { error: rpcError } = await supabase.rpc('admin_set_member_role', { p_user_id: target.id, p_role: nextRole });
              if (rpcError) throw rpcError;
              await refresh();
            } catch (err) {
              Alert.alert('Rol Değiştirilemedi', getErrorMessage(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const toggleActive = (target: Profile) => {
    const activate = target.status !== 'active';
    Alert.alert(
      activate ? 'Hesabı Etkinleştir' : 'Hesabı Devre Dışı Bırak',
      activate
        ? `${target.full_name} kullanıcısının lig erişimi yeniden açılsın mı?`
        : `${target.full_name} kullanıcısının lig erişimi kapatılsın mı? Kullanıcı verilere erişemez ve sıralamalarda görünmez; geçmiş kayıtları korunur.`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: activate ? 'Etkinleştir' : 'Devre Dışı Bırak',
          style: activate ? 'default' : 'destructive',
          onPress: async () => {
            setBusyId(target.id);
            try {
              const { error: rpcError } = await supabase.rpc('admin_set_member_active', { p_user_id: target.id, p_active: activate });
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

  const revokeInvitation = (inv: Invitation) => {
    Alert.alert('Daveti İptal Et', `${inv.email} adresine ait davet iptal edilsin mi? Davet kodu artık kullanılamaz.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'İptal Et',
        style: 'destructive',
        onPress: async () => {
          setBusyId(inv.id);
          try {
            const { error: rpcError } = await supabase.rpc('admin_revoke_invitation', { p_invitation_id: inv.id });
            if (rpcError) throw rpcError;
            await refresh();
          } catch (err) {
            Alert.alert('Davet İptal Edilemedi', getErrorMessage(err));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const header = <StackHeader title="Kullanıcı Yönetimi" subtitle="Üyeler, roller ve davetler" fallback="/admin" />;

  if (!data && loading) {
    return (
      <Screen>
        {header}
        <LoadingState message="Kullanıcılar yükleniyor..." />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <ErrorState message={error ?? 'Kullanıcılar yüklenemedi.'} onRetry={() => refresh().catch(() => undefined)} />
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

        <View style={styles.tabRow}>
          <Button title={`Üyeler (${members.length})`} variant={tab === 'members' ? 'primary' : 'secondary'} size="sm" onPress={() => setTab('members')} style={{ flex: 1 }} />
          <Button title={`Kodlar (${data.loginCodes.length})`} variant={tab === 'codes' ? 'primary' : 'secondary'} size="sm" onPress={() => setTab('codes')} style={{ flex: 1 }} />
          <Button title={`Davetler (${data.invitations.length})`} variant={tab === 'invitations' ? 'primary' : 'secondary'} size="sm" onPress={() => setTab('invitations')} style={{ flex: 1 }} />
        </View>

        {tab === 'members' ? (
          <>
            <Notice
              tone="info"
              icon="information-circle-outline"
              message="Her üye bir gerçek futbolcu profiliyle eşleşir. Rol değişiklikleri ve hesap kapatma işlemleri işlem geçmişine kaydedilir. Son yönetici düşürülemez veya kapatılamaz."
            />
            {members.map((member) => {
              const isSelf = member.id === me?.id;
              const player = member.player_id ? playersById[member.player_id] : null;
              const active = member.status === 'active';
              return (
                <Card key={member.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Avatar name={member.full_name} uri={member.avatar_url} size={44} highlight={member.role === 'admin'} />
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={type.h3} numberOfLines={1}>{member.full_name || 'İsimsiz Üye'}{isSelf ? ' (Sen)' : ''}</Text>
                      <Text style={type.small} numberOfLines={1}>{member.email}</Text>
                      <Text style={type.small} numberOfLines={1}>Futbolcu: {player?.full_name ?? '—'}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Badge label={roleLabel(member.role)} tone={member.role === 'admin' ? 'gold' : 'muted'} size="sm" />
                      <Badge label={active ? 'Aktif' : 'Devre Dışı'} tone={active ? 'green' : 'danger'} size="sm" />
                    </View>
                  </View>
                  {!isSelf ? (
                    <View style={styles.memberActions}>
                      <Button
                        title={member.role === 'admin' ? 'Oyuncu Yap' : 'Yönetici Yap'}
                        icon={member.role === 'admin' ? 'arrow-down-circle-outline' : 'shield-checkmark-outline'}
                        variant="secondary"
                        size="sm"
                        fullWidth={false}
                        onPress={() => changeRole(member)}
                        loading={busyId === member.id}
                        disabled={busyId !== null}
                      />
                      <Button
                        title={active ? 'Devre Dışı Bırak' : 'Etkinleştir'}
                        icon={active ? 'person-remove-outline' : 'person-add-outline'}
                        variant={active ? 'danger' : 'goldOutline'}
                        size="sm"
                        fullWidth={false}
                        onPress={() => toggleActive(member)}
                        loading={busyId === member.id}
                        disabled={busyId !== null}
                      />
                    </View>
                  ) : (
                    <Text style={[type.small, { marginTop: spacing.xs }]}>Kendi rolünü ve hesap durumunu bu ekrandan değiştiremezsin.</Text>
                  )}
                </Card>
              );
            })}
          </>
        ) : tab === 'codes' ? (
          <>
            <Notice
              tone="info"
              icon="key-outline"
              message="Her oyuncunun bir giriş kodu vardır. Kullanıcı yalnızca bu kodu girerek giriş yapar; aynı cihazda oturum açık kaldığı için kod tekrar sorulmaz."
            />
            <Button
              title="Eksik Kodları Oluştur"
              icon="key-outline"
              variant="secondary"
              onPress={generateMissingCodes}
              loading={codesBusy}
              disabled={codesBusy}
              style={{ marginBottom: spacing.xs }}
            />
            {data.players.length === 0 ? (
              <EmptyState icon="key-outline" title="Oyuncu yok" message="Giriş kodu oluşturmak için önce futbolcu ekleyin." />
            ) : (
              data.players.map((player) => {
                const loginCode = codeByPlayerId[player.id];
                const linkedMember = members.find((member) => member.player_id === player.id);
                return (
                  <Card key={player.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <View style={{ flex: 1, marginRight: spacing.xs }}>
                        <Text style={type.h3} numberOfLines={1}>
                          {player.jersey_number ? `#${player.jersey_number} · ` : ''}{player.full_name}
                        </Text>
                        <Text style={type.small} numberOfLines={1}>
                          {player.is_active ? 'Aktif oyuncu' : 'Pasif oyuncu'}
                          {linkedMember ? ` · ${linkedMember.full_name}${linkedMember.role === 'admin' ? ' (Yönetici)' : ''}` : ' · Henüz giriş yapılmadı'}
                        </Text>
                      </View>
                      {loginCode ? <Badge label="Kod hazır" tone="green" size="sm" /> : <Badge label="Kod yok" tone="warning" size="sm" />}
                    </View>
                    {loginCode ? (
                      <>
                        <View style={styles.codeRow}>
                          <Text style={type.small}>Giriş kodu:</Text>
                          <Text selectable style={styles.inviteCode}>{loginCode.code}</Text>
                        </View>
                        <View style={styles.memberActions}>
                          <Button title="Kodu Kopyala" icon="copy-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => copyCode(loginCode.code)} />
                        </View>
                      </>
                    ) : null}
                  </Card>
                );
              })
            )}
          </>
        ) : (
          <>
            {createdInvite ? (
              <Card style={{ marginBottom: spacing.sm, borderColor: colors.gold, backgroundColor: '#1B2A21' }}>
                <Text style={type.label}>YENİ DAVET OLUŞTURULDU</Text>
                <Text style={[type.body, { marginTop: 4 }]}>{createdInvite.email} adresine özel davet kodu:</Text>
                <Text selectable style={styles.inviteCodeBig}>{createdInvite.code}</Text>
                <Text style={[type.small, { marginBottom: spacing.xs }]}>Kodu üyeye kendi e-posta adresiyle birlikte ilet. Kod yalnızca bu e-posta ile kayıt sırasında kullanılabilir.</Text>
                <Button title="Kodu Kopyala" icon="copy-outline" size="sm" onPress={() => copyCode(createdInvite.code)} />
              </Card>
            ) : null}

            <Button
              title="Yeni Davet Oluştur"
              icon="person-add-outline"
              onPress={openInviteForm}
              disabled={eligiblePlayers.length === 0}
              style={{ marginBottom: spacing.xs }}
            />
            {eligiblePlayers.length === 0 ? (
              <Notice tone="warning" icon="alert-circle-outline" message="Davet oluşturulabilecek uygun futbolcu yok. Her futbolcu bir hesapla eşleşmiş veya bekleyen bir daveti var. Önce pasif bir futbolcuyu değiştirin ya da bekleyen bir daveti iptal edin." />
            ) : (
              <Text style={[type.small, { marginBottom: spacing.sm }]}>Davet edilebilecek {eligiblePlayers.length} uygun futbolcu var. Her hesap yalnızca kendi e-posta adresine tanımlı kodla kayıt olabilir.</Text>
            )}

            {data.invitations.length === 0 ? (
              <EmptyState icon="ticket-outline" title="Henüz davet yok" message="İlk üyeleri davet etmek için “Yeni Davet Oluştur” düğmesini kullan." />
            ) : (
              data.invitations.map((inv) => {
                const status = invitationStatus(inv);
                const player = playersById[inv.player_id];
                const pending = status.key === 'pending';
                return (
                  <Card key={inv.id} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <View style={{ flex: 1, marginRight: spacing.xs }}>
                        <Text style={type.h3} numberOfLines={1}>{inv.email}</Text>
                        <Text style={type.small} numberOfLines={1}>{player?.full_name ?? 'Futbolcu'} · {roleLabel(inv.role)}</Text>
                        <Text style={type.small}>Oluşturma: {formatShortDateTimeTR(inv.created_at)} · Bitiş: {formatShortDateTimeTR(inv.expires_at)}</Text>
                      </View>
                      <Badge label={status.label} tone={status.tone} size="sm" />
                    </View>
                    {pending ? (
                      <>
                        <View style={styles.codeRow}>
                          <Text style={type.small}>Davet kodu:</Text>
                          <Text selectable style={styles.inviteCode}>{inv.code}</Text>
                        </View>
                        <View style={styles.memberActions}>
                          <Button title="Kodu Kopyala" icon="copy-outline" variant="secondary" size="sm" fullWidth={false} onPress={() => copyCode(inv.code)} />
                          <Button title="Daveti İptal Et" icon="close-circle-outline" variant="danger" size="sm" fullWidth={false} onPress={() => revokeInvitation(inv)} loading={busyId === inv.id} disabled={busyId !== null} />
                        </View>
                      </>
                    ) : inv.status === 'accepted' && inv.accepted_at ? (
                      <Text style={[type.small, { marginTop: spacing.xs }]}>Kabul edilme: {formatShortDateTimeTR(inv.accepted_at)}</Text>
                    ) : null}
                  </Card>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      <SheetModal
        visible={formOpen}
        title="Yeni Davet Oluştur"
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button title="Davet Oluştur" icon="ticket-outline" onPress={createInvitation} loading={formBusy} disabled={formBusy} />
            <Button title="Vazgeç" variant="ghost" onPress={() => setFormOpen(false)} disabled={formBusy} style={{ marginTop: spacing.xs }} />
          </>
        }
      >
        {formError ? <Notice tone="danger" icon="alert-circle-outline" message={formError} /> : null}
        <SelectField
          label="Futbolcu"
          value={selectedPlayerId}
          options={playerOptions}
          onChange={setSelectedPlayerId}
          placeholder="Futbolcu seçiniz"
          helper="Yalnızca henüz bir hesapla eşleşmemiş ve bekleyen daveti olmayan aktif futbolcular listelenir."
        />
        <Input
          label="E-posta Adresi"
          value={inviteEmail}
          onChangeText={setInviteEmail}
          placeholder="uye@eposta.com"
          keyboardType="email-address"
          autoCapitalize="none"
          icon="mail-outline"
          helper="Davet kodu yalnızca bu e-posta adresiyle kullanılabilir."
        />
        <SelectField
          label="Rol"
          value={inviteRole}
          options={[
            { label: 'Oyuncu', value: 'manager', description: 'Normal fantasy yöneticisi' },
            { label: 'Yönetici', value: 'admin', description: 'Lig yönetimi yetkileri dahil' },
          ]}
          onChange={(value) => setInviteRole(value as 'manager' | 'admin')}
        />
        <SelectField
          label="Davet Geçerlilik Süresi"
          value={inviteDays}
          options={[
            { label: '1 gün', value: '1' },
            { label: '3 gün', value: '3' },
            { label: '7 gün', value: '7' },
            { label: '14 gün', value: '14' },
            { label: '30 gün', value: '30' },
          ]}
          onChange={setInviteDays}
        />
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  tabRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  inviteCodeBig: { fontFamily: font.mono, fontSize: 28, letterSpacing: 3, color: colors.gold, marginVertical: spacing.xs },
  inviteCode: { fontFamily: font.mono, fontSize: 15, letterSpacing: 1.5, color: colors.gold, marginLeft: spacing.xs },
  codeRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs, backgroundColor: 'rgba(7,16,11,0.45)', borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 5, alignSelf: 'flex-start' },
});
