import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Input, Notice, SectionTitle } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { getErrorMessage } from '@/lib/errors';
import { colors, spacing, type } from '@/lib/theme';

export const ACCOUNT_DELETION_PHRASE = 'HESABIMI SIL';

function normalizeConfirmation(value: string): string {
  return value
    .trim()
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/\s+/g, ' ');
}

/**
 * Permanent account deletion form. Used on the profile screen and on the
 * deactivated screen so every account type can delete itself inside the app.
 * Verifies the player's persistent login code instead of a password.
 */
export function AccountDeletionCard({ showHeading = true }: { showHeading?: boolean }) {
  const { profile, signOut } = useAuth();
  const [loginCode, setLoginCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const deleteAccount = async () => {
    setBusy(true);
    setError(null);
    try {
      // Validate login code, confirmation and the last-admin rule first. If this fails,
      // the account and its avatar stay untouched.
      const { error: verifyError } = await supabase.rpc('verify_account_deletion', {
        p_code: loginCode,
        p_confirmation: confirmation.trim(),
      });
      if (verifyError) throw verifyError;

      if (profile?.id) {
        try {
          const { data: files } = await supabase.storage.from('avatars').list(profile.id);
          const paths = (files ?? [])
            .map((file) => `${profile.id}/${file.name}`)
            .filter((path) => Boolean(path));
          if (paths.length > 0) {
            await supabase.storage.from('avatars').remove(paths);
          }
        } catch {
          // The RPC also removes avatar object records. Never block account deletion on storage.
        }
      }

      const { error: rpcError } = await supabase.rpc('delete_my_account', {
        p_code: loginCode,
        p_confirmation: confirmation.trim(),
      });
      if (rpcError) throw rpcError;

      setLoginCode('');
      setConfirmation('');
      await signOut();
      Alert.alert('Hesabın Silindi', 'Baklava United FC hesabın ve kişisel verilerin kalıcı olarak silindi.');
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Hesap silinemedi. Lütfen tekrar deneyin.'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    setError(null);
    if (!loginCode.replace(/\s+/g, '')) {
      setError('Hesabını silmek için giriş kodunu gir.');
      return;
    }
    if (normalizeConfirmation(confirmation) !== ACCOUNT_DELETION_PHRASE) {
      setError(`Onay için kutuya ${ACCOUNT_DELETION_PHRASE} yazmalısın.`);
      return;
    }
    Alert.alert(
      'Hesabını Kalıcı Olarak Sil',
      'Bu işlem geri alınamaz. Hesabın, adın, e-postan, fotoğrafın, kadroların, puanların, bildirimlerin ve cihaz kayıtların kalıcı olarak silinecek. Devam etmek istediğine emin misin?',
      [
        { text: 'Vazgeç', style: 'cancel' },
        {
          text: 'Kalıcı Olarak Sil',
          style: 'destructive',
          onPress: () => {
            deleteAccount().catch(() => undefined);
          },
        },
      ],
    );
  };

  return (
    <View>
      {showHeading ? (
        <SectionTitle
          title="Hesabımı Sil"
          subtitle="Kalıcı hesap silme. Bu işlem geri alınamaz."
          style={{ marginTop: spacing.xl }}
        />
      ) : null}
      <Card style={{ borderColor: 'rgba(255,111,111,0.3)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              backgroundColor: 'rgba(255,111,111,0.12)',
              borderWidth: 1,
              borderColor: 'rgba(255,111,111,0.3)',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: spacing.sm,
            }}
          >
            <Ionicons name="trash-outline" size={20} color={colors.danger} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={type.h3}>Hesabımı Kalıcı Olarak Sil</Text>
            <Text style={type.small}>Tüm hesap verilerin silinir. Bu işlem geri alınamaz.</Text>
          </View>
        </View>
        {error ? <Notice tone="danger" icon="alert-circle-outline" message={error} /> : null}
        <Text style={[type.bodyMuted, { marginBottom: spacing.sm }]}>
          Silinecekler: adın, e-posta adresin, profil fotoğrafın, lig üyeliğin, kadroların, fantasy puanların, ödüllerin, bildirimlerin, push cihaz kayıtların ve cihazdaki profil önbelleğin. Ligdeki futbolcu istatistikleri ve diğer üyelerin kayıtları korunur. Hesabına bağlı yönetici işlem geçmişi kayıtları kaldırılır; yerine genel bir hesap silme kaydı eklenir. Giriş kodun da geçersiz olur.
        </Text>
        <Input
          label="Giriş Kodunu Doğrula"
          value={loginCode}
          onChangeText={setLoginCode}
          placeholder="10 haneli giriş kodun"
          autoCapitalize="characters"
          icon="key-outline"
          helper="Giriş kodun yoksa lig yöneticisinden alabilirsin."
          maxLength={20}
        />
        <Input
          label="Onay Metni"
          value={confirmation}
          onChangeText={setConfirmation}
          placeholder={ACCOUNT_DELETION_PHRASE}
          autoCapitalize="characters"
          icon="alert-circle-outline"
          helper={`Onaylamak için büyük harflerle ${ACCOUNT_DELETION_PHRASE} yaz.`}
          maxLength={30}
        />
        <Button
          title={busy ? 'Hesap siliniyor...' : 'Hesabımı Kalıcı Olarak Sil'}
          icon="trash-outline"
          variant="danger"
          onPress={confirmDelete}
          loading={busy}
          disabled={busy}
        />
      </Card>
    </View>
  );
}
