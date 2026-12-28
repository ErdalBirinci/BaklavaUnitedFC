import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AccountDeletionCard } from '@/components/AccountDeletionCard';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Crest } from '@/components/Crest';
import { Button, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { spacing, type } from '@/lib/theme';

export default function DeactivatedScreen() {
  const { profile, refreshProfile, signOut } = useAuth();
  const [checking, setChecking] = useState(false);

  const checkAgain = async () => {
    setChecking(true);
    await refreshProfile();
    setChecking(false);
  };

  return (
    <AuthScaffold center>
      <View style={{ alignItems: 'center' }}>
        <Crest size={112} />
      </View>
      <Text style={[type.h1, { textAlign: 'center', marginTop: spacing.lg }]}>Hesabın Devre Dışı</Text>
      <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.sm }]}>
        {profile?.full_name ? `Merhaba ${profile.full_name}, ` : ''}hesabın bir lig yöneticisi tarafından devre dışı bırakıldı. Bu süre içinde lig verilerine erişemezsin.
      </Text>
      <View style={{ height: spacing.lg }} />
      <Notice
        tone="info"
        icon="help-circle-outline"
        message="Hesabının yeniden açılması için lig yöneticisiyle iletişime geç. Yönetici hesabını etkinleştirdikten sonra aşağıdaki butonla durumu yeniden kontrol edebilirsin."
      />
      <Button title="Durumu Yeniden Kontrol Et" icon="refresh" variant="goldOutline" onPress={checkAgain} loading={checking} />
      <Button title="Çıkış Yap" icon="log-out-outline" variant="ghost" onPress={() => signOut().catch(() => undefined)} style={{ marginTop: spacing.xs }} />
      <View style={{ width: '100%', marginTop: spacing.lg }}>
        <AccountDeletionCard />
      </View>
    </AuthScaffold>
  );
}
