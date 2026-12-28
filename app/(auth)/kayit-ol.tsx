import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { AuthHeader, AuthScaffold } from '@/components/AuthScaffold';
import { Button, Input, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { isValidEmail, normalizeInviteCode, validateFullName, validateInviteCode, validatePassword } from '@/lib/validation';
import { colors, spacing, type } from '@/lib/theme';

interface FormErrors {
  fullName?: string;
  email?: string;
  code?: string;
  password?: string;
  confirm?: string;
}

export default function RegisterScreen() {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const normalizedCode = normalizeInviteCode(code);
    const nextErrors: FormErrors = {};
    const nameError = validateFullName(fullName);
    const codeError = validateInviteCode(normalizedCode);
    const passwordError = validatePassword(password);
    if (nameError) nextErrors.fullName = nameError;
    if (!isValidEmail(email)) nextErrors.email = 'Geçerli bir e-posta adresi girin.';
    if (codeError) nextErrors.code = codeError;
    if (passwordError) nextErrors.password = passwordError;
    if (confirm !== password) nextErrors.confirm = 'Şifreler birbiriyle uyuşmuyor.';
    setErrors(nextErrors);
    setServerError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: { full_name: cleanName },
          emailRedirectTo: Linking.createURL('davet'),
        },
      });
      if (error) throw error;

      if (data.session) {
        const { error: redeemError } = await supabase.rpc('redeem_invitation', {
          p_code: normalizedCode,
          p_full_name: cleanName,
        });
        if (redeemError) {
          await AsyncStorage.setItem('baklava:pending_invite', JSON.stringify({ code: normalizedCode, fullName: cleanName }));
          router.replace({ pathname: '/(auth)/davet', params: { code: normalizedCode, error: getErrorMessage(redeemError) } });
          return;
        }
        await AsyncStorage.removeItem('baklava:pending_invite');
        await refreshProfile();
        router.replace('/(tabs)');
        return;
      }

      // Email confirmation is enabled on the hosted project.
      await AsyncStorage.setItem('baklava:pending_invite', JSON.stringify({ code: normalizedCode, fullName: cleanName }));
      router.replace({ pathname: '/(auth)/eposta-dogrula', params: { email: cleanEmail } });
    } catch (error) {
      setServerError(
        isNetworkError(error)
          ? 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.'
          : getErrorMessage(error, 'Kayıt tamamlanamadı. Lütfen bilgilerinizi kontrol edin.'),
      );
      setSubmitting(false);
    }
  };

  return (
    <AuthScaffold>
      <AuthHeader title="Davet Kodu ile Kayıt Ol" subtitle="Lige katılmak için davet kodunu doğrula." />

      {serverError ? <Notice tone="danger" icon="alert-circle-outline" message={serverError} /> : null}

      <Notice
        tone="gold"
        icon="ticket-outline"
        message="Davet kodu, ligin yöneticisi tarafından e-posta adresinize özel olarak oluşturulur. Kod yalnızca aynı e-posta adresiyle kullanılabilir."
      />

      <Input
        label="Ad Soyad"
        value={fullName}
        onChangeText={setFullName}
        placeholder="Görünen adınız"
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        icon="person-outline"
        error={errors.fullName}
      />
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
        helper="Davet kodu bu e-posta adresine tanımlanmış olmalıdır."
      />
      <Input
        label="Davet Kodu"
        value={code}
        onChangeText={(text) => setCode(normalizeInviteCode(text))}
        placeholder="10 karakterlik kod"
        autoCapitalize="characters"
        icon="key-outline"
        error={errors.code}
        maxLength={10}
        helper="Kod büyük harf ve rakamlardan oluşur."
      />
      <Input
        label="Şifre"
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
        label="Şifre Tekrar"
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Şifrenizi tekrar girin"
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        icon="shield-checkmark-outline"
        error={errors.confirm}
        onSubmitEditing={submit}
        returnKeyType="done"
      />

      <Button title="Kayıt Ol" icon="person-add-outline" onPress={submit} loading={submitting} style={{ marginTop: spacing.xs }} />

      <View style={styles.footer}>
        <Text style={type.bodyMuted}>Zaten hesabın var mı?</Text>
        <Text style={[styles.link, { marginLeft: 6 }]} onPress={() => router.replace('/(auth)/giris-yap')} accessibilityRole="button">
          Giriş yap
        </Text>
      </View>
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, flexWrap: 'wrap' },
  link: { color: colors.gold, fontSize: 14, fontWeight: '700', paddingVertical: 4 },
});
