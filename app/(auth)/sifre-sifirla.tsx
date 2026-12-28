import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AuthHeader, AuthScaffold } from '@/components/AuthScaffold';
import { Button, Input, LoadingState, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { validatePassword } from '@/lib/validation';
import { spacing, type } from '@/lib/theme';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { session, profile, loading } = useAuth();
  const [waitingForLink, setWaitingForLink] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setWaitingForLink(false), 1800);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (session) setWaitingForLink(false);
  }, [session]);

  const submit = async () => {
    const nextErrors: { password?: string; confirm?: string } = {};
    const passwordError = validatePassword(password);
    if (passwordError) nextErrors.password = passwordError;
    if (confirm !== password) nextErrors.confirm = 'Şifreler birbiriyle uyuşmuyor.';
    setErrors(nextErrors);
    setServerError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setDone(true);
    } catch (error) {
      setServerError(getErrorMessage(error, 'Şifreniz güncellenemedi. Bağlantının süresi dolmuş olabilir.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || waitingForLink) {
    return (
      <AuthScaffold center>
        <LoadingState message="Güvenli bağlantı doğrulanıyor..." />
      </AuthScaffold>
    );
  }

  if (done) {
    return (
      <AuthScaffold center>
        <View style={styles.successIcon}>
          <Text style={{ fontSize: 34 }}>✓</Text>
        </View>
        <Text style={[type.h1, { textAlign: 'center' }]}>Şifren Güncellendi</Text>
        <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.sm }]}>
          Yeni şifrenle giriş yapabilirsin. Güvenliğin için diğer cihazlardaki oturumların kapatılmasını öneririz.
        </Text>
        <View style={{ height: spacing.xl }} />
        <Button
          title={profile && profile.role !== 'invited' ? 'Ana Sayfaya Git' : 'Devam Et'}
          icon="arrow-forward-outline"
          onPress={() => router.replace(profile && profile.role !== 'invited' ? '/(tabs)' : '/(auth)/davet')}
        />
        <Button title="Çıkış Yap" variant="ghost" onPress={() => supabase.auth.signOut().catch(() => undefined)} style={{ marginTop: spacing.xs }} />
      </AuthScaffold>
    );
  }

  if (!session) {
    return (
      <AuthScaffold>
        <AuthHeader title="Şifre Sıfırlama" subtitle="Bağlantı doğrulanamadı." />
        <Notice
          tone="warning"
          icon="alert-circle-outline"
          title="Bağlantı geçersiz veya süresi dolmuş"
          message="Şifre sıfırlama bağlantıları yalnızca bir kez ve sınırlı bir süre için geçerlidir. Yeni bir bağlantı isteyip bu ekranı tekrar açabilirsin."
        />
        <Button title="Yeni Bağlantı İste" icon="mail-outline" onPress={() => router.replace('/(auth)/sifremi-unuttum')} />
        <Button title="Giriş Ekranına Dön" variant="ghost" onPress={() => router.replace('/(auth)/giris-yap')} style={{ marginTop: spacing.xs }} />
      </AuthScaffold>
    );
  }

  return (
    <AuthScaffold>
      <AuthHeader title="Yeni Şifre Belirle" subtitle="Hesabın için güçlü bir şifre seç." backTo="/(auth)/giris" />
      {serverError ? <Notice tone="danger" icon="alert-circle-outline" message={serverError} /> : null}
      <Input
        label="Yeni Şifre"
        value={password}
        onChangeText={setPassword}
        placeholder="En az 8 karakter"
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        icon="lock-closed-outline"
        error={errors.password}
      />
      <Input
        label="Yeni Şifre Tekrar"
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Yeni şifrenizi tekrar girin"
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        icon="shield-checkmark-outline"
        error={errors.confirm}
        onSubmitEditing={submit}
        returnKeyType="done"
      />
      <Button title="Şifremi Güncelle" icon="checkmark-circle-outline" onPress={submit} loading={submitting} />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  successIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(57,216,120,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(57,216,120,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: spacing.lg,
  },
});
