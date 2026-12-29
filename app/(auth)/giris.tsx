import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Crest } from '@/components/Crest';
import { Button } from '@/components/ui';
import { colors, font, spacing, type } from '@/lib/theme';

export default function WelcomeScreen() {
  const router = useRouter();

  return (
    <AuthScaffold center>
      <View style={styles.hero}>
        <Crest size={168} />
        <Text style={styles.overline}>ÖZEL FANTASY LİGİ · KURULUŞ 2026</Text>
        <Text style={styles.title}>BAKLAVA{'\n'}UNITED FC</Text>
        <View style={styles.divider}>
          <View style={styles.line} />
          <View style={styles.diamond} />
          <View style={styles.line} />
        </View>
        <Text style={styles.tagline}>Bir Takım. Yedi Seçim. Tek Şampiyon.</Text>
        <Text style={styles.description}>
          Her Cuma sahada, her hafta zirvede. 26 futbolcudan yedisini seç, kaptanını belirle ve arkadaşlarınla sezon boyunca yarış.
        </Text>
      </View>

      <View style={styles.actions}>
        <Button title="Giriş Yap" icon="log-in-outline" onPress={() => router.push('/(auth)/giris-yap')} />
        <Button
          title="Davet Kodu ile Kayıt Ol"
          icon="ticket-outline"
          variant="goldOutline"
          onPress={() => router.push('/(auth)/kayit-ol')}
          style={{ marginTop: spacing.sm }}
        />
        <Text style={styles.note}>Lig yalnızca davetli üyelere açıktır. Kayıt için size özel davet kodu gerekir.</Text>
      </View>

      <View style={styles.facts}>
        <Text style={styles.fact}>26 FUTBOLCU</Text>
        <View style={styles.dot} />
        <Text style={styles.fact}>7 SEÇİM</Text>
        <View style={styles.dot} />
        <Text style={styles.fact}>1 KAPTAN</Text>
        <View style={styles.dot} />
        <Text style={styles.fact}>1,5x PUAN</Text>
      </View>
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center' },
  overline: {
    fontFamily: font.bodyMedium,
    fontWeight: '700',
    fontSize: 10,
    letterSpacing: 2.1,
    color: colors.gold,
    marginTop: spacing.xl,
  },
  title: {
    fontFamily: font.displayBold,
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: 1.2,
    textAlign: 'center',
    color: colors.text,
    marginTop: spacing.sm,
  },
  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.md, width: 190 },
  line: { flex: 1, height: 1, backgroundColor: 'rgba(216,180,90,0.5)' },
  diamond: { width: 9, height: 9, backgroundColor: colors.gold, transform: [{ rotate: '45deg' }], marginHorizontal: spacing.sm },
  tagline: {
    fontFamily: font.displayBold,
    fontSize: 18,
    lineHeight: 26,
    color: colors.goldSoft,
    textAlign: 'center',
  },
  description: {
    ...type.bodyMuted,
    textAlign: 'center',
    marginTop: spacing.sm,
    maxWidth: 360,
  },
  actions: { marginTop: spacing.xxl },
  note: { ...type.small, textAlign: 'center', marginTop: spacing.md, lineHeight: 18 },
  facts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: spacing.xxl, gap: 7 },
  fact: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 9.5, letterSpacing: 1.2, color: colors.dim },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.goldDark },
});
