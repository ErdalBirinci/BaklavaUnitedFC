import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AccountDeletionCard } from '@/components/AccountDeletionCard';
import { AuthHeader, AuthScaffold } from '@/components/AuthScaffold';
import { Button, Input, Notice } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { normalizeInviteCode, validateFullName, validateInviteCode } from '@/lib/validation';
import { colors, spacing, type } from '@/lib/theme';

export default function InvitationScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  const { profile, refreshProfile, signOut } = useAuth();
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<{ fullName?: string; code?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const loadPending = async () => {
      let storedCode = '';
      let storedName = '';
      try {
        const raw = await AsyncStorage.getItem('baklava:pending_invite');
        if (raw) {
          const parsed = JSON.parse(raw) as { code?: string; fullName?: string };
          storedCode = parsed.code ?? '';
          storedName = parsed.fullName ?? '';
        }
      } catch {
        // ignore corrupt storage
      }
      if (!active) return;
      const paramCode = typeof params.code === 'string' ? params.code : '';
      setCode(normalizeInviteCode(paramCode || storedCode));
      setFullName((prev) => prev || storedName || profile?.full_name || '');
      const paramError = typeof params.error === 'string' ? params.error : '';
      if (paramError) setServerError(paramError);
      setReady(true);
    };
    loadPending();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    const normalizedCode = normalizeInviteCode(code);
    const nextErrors: { fullName?: string; code?: string } = {};
    const nameError = validateFullName(fullName);
    const codeError = validateInviteCode(normalizedCode);
    if (nameError) nextErrors.fullName = nameError;
    if (codeError) nextErrors.code = codeError;
    setErrors(nextErrors);
    setServerError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.rpc('redeem_invitation', {
        p_code: normalizedCode,
        p_full_name: fullName.trim(),
      });
      if (error) throw error;
      await AsyncStorage.removeItem('baklava:pending_invite');
      await refreshProfile();
      router.replace('/(tabs)');
    } catch (error) {
      setServerError(getErrorMessage(error, 'Davet doğrulanamadı. Kodu kontrol edip tekrar deneyin.'));
      setSubmitting(false);
    }
  };

  return (
    <AuthScaffold>
      <AuthHeader title="Davetini Tamamla" subtitle="Hesabını lige bağlamak için son adım." backTo="/(auth)/giris" />

      <Notice
        tone="gold"
        icon="shield-checkmark-outline"
        title="Hesabın oluşturuldu"
        message={`${profile?.email ?? 'E-posta adresin'} ile giriş yaptın. Davet kodunu doğruladığında lige katılacak ve sana ayrılmış gerçek futbolcu profiliyle eşleşeceksin.`}
      />

      {serverError ? <Notice tone="danger" icon="alert-circle-outline" message={serverError} /> : null}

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
        helper="Sıralamalarda ve kadro ekranlarında bu ad görünür."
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
        editable={ready}
        helper="Kod büyük harf ve rakamlardan oluşur."
        onSubmitEditing={submit}
        returnKeyType="done"
      />

      <Button title="Lige Katıl" icon="checkmark-circle-outline" onPress={submit} loading={submitting} disabled={!ready} style={{ marginTop: spacing.xs }} />

      <View style={styles.footer}>
        <Text style={type.small}>Yanlış hesapla mı giriş yaptın?</Text>
        <Text style={styles.link} onPress={() => signOut().catch(() => undefined)} accessibilityRole="button">
          Çıkış yap
        </Text>
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <AccountDeletionCard showHeading={false} />
      </View>
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, flexWrap: 'wrap', gap: 6 },
  link: { color: colors.gold, fontSize: 13, fontWeight: '700', paddingVertical: 4 },
});
