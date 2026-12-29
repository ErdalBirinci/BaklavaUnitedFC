import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import * as Clipboard from 'expo-clipboard';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  OfflineNotice,
  Screen,
  StackHeader,
} from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useQuery } from '@/hooks/useQuery';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { LoginCode, Player, Profile } from '@/lib/types';
import { roleLabel } from '@/lib/format';

interface UsersData {
  profiles: Profile[];
  players: Player[];
  loginCodes: LoginCode[];
}

async function loadUsersData(): Promise<UsersData> {
  const [profilesRes, playersRes, loginCodesRes] = await Promise.all([
    supabase.from('profiles').select('*').not('league_id', 'is', null),
    supabase.from('players').select('*').order('jersey_number'),
    supabase.from('login_codes').select('*').order('created_at', { ascending: true }),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  if (playersRes.error) throw playersRes.error;
  if (loginCodesRes.error) throw loginCodesRes.error;
  return {
    profiles: (profilesRes.data ?? []) as Profile[],
    players: (playersRes.data ?? []) as Player[],
    loginCodes: (loginCodesRes.data ?? []) as LoginCode[],
  };
}

export default function AdminUsersScreen() {
  const { profile: me } = useAuth();
  const { data, loading, error, refreshing, refresh, stale } = useQuery<UsersData>('admin-users', loadUsersData);
  const [tab, setTab] = useState<'members' | 'codes'>('members');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [codesBusy, setCodesBusy] = useState(false);

  const players = data?.players ?? [];
  const loginCodes = data?.loginCodes ?? [];

  const members = useMemo(
    () =>
      [...(data?.profiles ?? [])]
        .filter((profile) => profile.role === 'manager' || profile.role === 'admin')
        .sort((a, b) => (a.role === b.role ? a.full_name.localeCompare(b.full_name, 'tr') : a.role === 'admin' ? -1 : 1)),
    [data?.profiles],
  );

  const codeByPlayerId = useMemo(() => {
    const map: Record<string, LoginCode> = {};
    for (const loginCode of loginCodes) map[loginCode.player_id] = loginCode;
    return map;
  }, [loginCodes]);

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

  const header = <StackHeader title="Kullanıcı Yönetimi" subtitle="Üyeler, roller ve giriş kodları" fallback="/admin" />;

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
          <Button title={`Kodlar (${loginCodes.length})`} variant={tab === 'codes' ? 'primary' : 'secondary'} size="sm" onPress={() => setTab('codes')} style={{ flex: 1 }} />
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
              const player = member.player_id ? players.find((item) => item.id === member.player_id) : null;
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
        ) : (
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
            {players.length === 0 ? (
              <EmptyState icon="key-outline" title="Oyuncu yok" message="Giriş kodu oluşturmak için önce futbolcu ekleyin." />
            ) : (
              players.map((player) => {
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
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  tabRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.md },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  inviteCode: { fontFamily: font.mono, fontSize: 15, letterSpacing: 1.5, color: colors.gold, marginLeft: spacing.xs },
  codeRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs, backgroundColor: 'rgba(7,16,11,0.45)', borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 5, alignSelf: 'flex-start' },
});
