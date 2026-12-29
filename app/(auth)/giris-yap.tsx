import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { AuthHeader, AuthScaffold } from '@/components/AuthScaffold';
import { Button, Input, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { getErrorMessage, isNetworkError } from '@/lib/errors';
import { normalizeInviteCode, validateInviteCode } from '@/lib/validation';
import { spacing } from '@/lib/theme';

interface CodeLoginResponse {
  ok?: boolean;
  token_hash?: string;
  error?: string;
}

export default function LoginScreen() {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const normalizedCode = normalizeInviteCode(code);
    const codeError = validateInviteCode(normalizedCode);
    setError(codeError);
    setServerError(null);
    if (codeError) return;

    setSubmitting(true);
    try {
      const { data, error: functionError } = await supabase.functions.invoke('code-login', {
        body: { code: normalizedCode },
      });
      if (functionError) throw functionError;

      const result = (data ?? {}) as CodeLoginResponse;
      if (!result.ok || !result.token_hash) {
        setServerError(result.error ?? 'Giriş kodu doğrulanamadı. Kodu kontrol edip tekrar deneyin.');
        setSubmitting(false);
        return;
      }

      const { error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: result.token_hash,
        type: 'magiclink',
      });
      if (verifyError) throw verifyError;

      await refreshProfile();
      router.replace('/(tabs)');
    } catch (err) {
      setServerError(
        isNetworkError(err)
          ? 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.'
          : getErrorMessage(err, 'Giriş yapılamadı. Kodu kontrol edip tekrar deneyin.'),
      );
      setSubmitting(false);
    }
  };

  return (
    <AuthScaffold>
      <AuthHeader title="Giriş Yap" subtitle="Sana verilen giriş kodunu gir." />

      {serverError ? <Notice tone="danger" icon="alert-circle-outline" message={serverError} /> : null}

      <Notice
        tone="gold"
        icon="key-outline"
        message="Bu cihazda bir kez kodla giriş yaptıktan sonra oturumun açık kalır; uygulamayı tekrar açtığında kod sorulmaz."
      />

      <Input
        label="Giriş Kodu"
        value={code}
        onChangeText={(text) => setCode(normalizeInviteCode(text))}
        placeholder="10 karakterlik kod"
        autoCapitalize="characters"
        autoComplete="one-time-code"
        icon="key-outline"
        error={error}
        maxLength={10}
        helper="Kod büyük harf ve rakamlardan oluşur. Kodu ligin yöneticisinden alabilirsin."
        returnKeyType="done"
        onSubmitEditing={submit}
      />

      <Button title="Giriş Yap" icon="log-in-outline" onPress={submit} loading={submitting} style={{ marginTop: spacing.sm }} />
    </AuthScaffold>
  );
}
