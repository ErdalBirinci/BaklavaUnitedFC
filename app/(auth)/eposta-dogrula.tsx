import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Button, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { spacing, type } from '@/lib/theme';

export default function VerifyEmailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const { session, profile } = useAuth();
  const email = typeof params.email === 'string' ? params.email : '';

  return (
    <AuthScaffold center>
      <View style={styles.iconCircle}>
        <Text style={{ fontSize: 34 }}>✉️</Text>
      </View>
      <Text style={[type.h1, { textAlign: 'center' }]}>E-postanı Doğrula</Text>
      <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.sm }]}>
        {email ? `${email} adresine bir doğrulama bağlantısı gönderdik. ` : 'E-posta adresine bir doğrulama bağlantısı gönderdik. '}
        Gelen kutunu kontrol et ve bağlantıya dokun. Bağlantı uygulamayı açarak kaydını tamamlar.
      </Text>

      <View style={{ height: spacing.lg }} />
      <Notice
        tone="info"
        icon="information-circle-outline"
        message="E-postayı görmediysen spam klasörünü kontrol et. Bağlantı bir süre sonra geçersiz olursa kayıt ekranından yeni bir davet süreci başlatabilirsin."
      />

      {session && profile?.role === 'invited' ? (
        <Button title="Davetimi Tamamla" icon="ticket-outline" onPress={() => router.replace('/(auth)/davet')} />
      ) : (
        <Button title="Giriş Ekranına Dön" icon="log-in-outline" onPress={() => router.replace('/(auth)/giris-yap')} />
      )}
      <Button title="Ana Sayfaya Dön" variant="ghost" onPress={() => router.replace('/(auth)/giris')} style={{ marginTop: spacing.xs }} />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  iconCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(216,180,90,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: spacing.lg,
  },
});
