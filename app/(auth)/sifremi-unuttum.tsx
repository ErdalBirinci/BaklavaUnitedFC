import React, { useState } from 'react';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { AuthHeader, AuthScaffold } from '@/components/AuthScaffold';
import { Button, Input, Notice } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { isValidEmail } from '@/lib/validation';
import { spacing } from '@/lib/theme';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setServerError(null);
    if (!isValidEmail(email)) {
      setError('Geçerli bir e-posta adresi girin.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: Linking.createURL('sifre-sifirla'),
      });
      if (resetError) throw resetError;
      setSent(true);
    } catch (err) {
      setServerError(
        isNetworkError(err)
          ? 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.'
          : getErrorMessage(err, 'Şifre sıfırlama isteği gönderilemedi. Lütfen tekrar deneyin.'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthScaffold>
      <AuthHeader title="Şifremi Unuttum" subtitle="E-posta adresine güvenli bir sıfırlama bağlantısı gönderelim." />

      {sent ? (
        <>
          <Notice
            tone="green"
            icon="mail-open-outline"
            title="Bağlantı gönderildi"
            message={`${email.trim().toLowerCase()} adresine şifre sıfırlama bağlantısı gönderdik. Bağlantıya dokunarak yeni şifreni belirleyebilirsin. Bağlantı bir süre için geçerlidir.`}
          />
          <Button title="Giriş Ekranına Dön" icon="arrow-back-outline" onPress={() => router.replace('/(auth)/giris-yap')} />
          <Button title="Farklı bir e-posta dene" variant="ghost" onPress={() => setSent(false)} style={{ marginTop: spacing.xs }} />
        </>
      ) : (
        <>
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
            error={error}
            onSubmitEditing={submit}
            returnKeyType="send"
            helper="Hesabına kayıtlı e-posta adresini gir."
          />
          <Button title="Sıfırlama Bağlantısı Gönder" icon="paper-plane-outline" onPress={submit} loading={submitting} />
        </>
      )}
    </AuthScaffold>
  );
}
