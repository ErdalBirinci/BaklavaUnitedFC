import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AuthHeader, AuthScaffold } from '@/components/AuthScaffold';
import { Button, Input, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { isValidEmail } from '@/lib/validation';
import { colors, spacing, type } from '@/lib/theme';

export default function LoginScreen() {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const nextErrors: { email?: string; password?: string } = {};
    if (!isValidEmail(email)) nextErrors.email = 'Geçerli bir e-posta adresi girin.';
    if (!password) nextErrors.password = 'Şifrenizi girin.';
    setErrors(nextErrors);
    setServerError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw error;
      // Auth state change loads the profile; the root navigator routes by role.
      await refreshProfile();
    } catch (error) {
      setServerError(
        isNetworkError(error)
          ? 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.'
          : getErrorMessage(error, 'Giriş yapılamadı. Bilgilerinizi kontrol edin.'),
      );
      setSubmitting(false);
    }
  };

  return (
    <AuthScaffold>
      <AuthHeader title="Giriş Yap" subtitle="Takımına ve lige geri dön." />

      {serverError ? <Notice tone="danger" icon="alert-circle-outline" message={serverError} /> : null}

      <Input
        label="E-posta Adresi"
        value={email}
        onChangeText={setEmail}
        placeholder="ornek@eposta.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        icon="mail-outline"
        error={errors.email}
        returnKeyType="next"
      />
      <Input
        label="Şifre"
        value={password}
        onChangeText={setPassword}
        placeholder="Şifrenizi girin"
        secure
        autoComplete="password"
        textContentType="password"
        icon="lock-closed-outline"
        error={errors.password}
        returnKeyType="done"
        onSubmitEditing={submit}
      />

      <Button title="Giriş Yap" icon="log-in-outline" onPress={submit} loading={submitting} style={{ marginTop: spacing.sm }} />

      <Pressable
        onPress={() => router.push('/(auth)/sifremi-unuttum')}
        style={styles.linkRow}
        accessibilityRole="button"
        accessibilityLabel="Şifremi unuttum"
      >
        <Text style={styles.link}>Şifremi unuttum</Text>
      </Pressable>

      <View style={styles.footer}>
        <Text style={type.bodyMuted}>Henüz hesabın yok mu?</Text>
        <Pressable onPress={() => router.push('/(auth)/kayit-ol')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Davet kodu ile kayıt ol">
          <Text style={[styles.link, { marginLeft: 6 }]}>Davet kodu ile kayıt ol</Text>
        </Pressable>
      </View>
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  linkRow: { alignSelf: 'center', paddingVertical: spacing.md, paddingHorizontal: spacing.sm },
  link: { color: colors.gold, fontSize: 14, fontFamily: 'System', fontWeight: '700' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.md, flexWrap: 'wrap' },
});
