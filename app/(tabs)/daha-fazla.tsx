import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '@/lib/alert';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { Avatar, Badge, BrandHeader, Card, Screen, type IconName } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { deactivateCurrentPushToken } from '@/lib/push';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import { roleLabel } from '@/lib/format';

interface MenuItem {
  key: string;
  title: string;
  subtitle: string;
  icon: IconName;
  route: string;
  badge?: number;
  tone?: 'gold' | 'green' | 'info' | 'muted';
}

export default function MoreScreen() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { unreadCount } = useNotifications();
  const [signingOut, setSigningOut] = useState(false);

  if (!profile) {
    return (
      <Screen>
        <View />
      </Screen>
    );
  }

  const items: MenuItem[] = [
    { key: 'official', title: 'Resmi Kadrolar', subtitle: 'Her haftanın resmi A/B kadroları ve skorları', icon: 'clipboard-outline', route: '/resmi-kadrolar', tone: 'gold' },
    { key: 'players', title: 'Oyuncu İstatistikleri', subtitle: 'Gol krallığı, asist krallığı ve oyuncu profilleri', icon: 'stats-chart-outline', route: '/oyuncular', tone: 'green' },
    { key: 'awards', title: 'Ödüller', subtitle: 'Haftanın şampiyonu, golcüsü ve en iyi kaptanı', icon: 'trophy-outline', route: '/oduller', tone: 'gold' },
    { key: 'notifications', title: 'Bildirimler', subtitle: 'Kadro kilidi, sonuçlar ve hatırlatmalar', icon: 'notifications-outline', route: '/bildirimler', badge: unreadCount, tone: 'info' },
    { key: 'profile', title: 'Profilim', subtitle: 'Görünen ad, fotoğraf, bildirim izni ve hesap', icon: 'person-circle-outline', route: '/profil', tone: 'muted' },
    { key: 'help', title: 'Yardım ve Kurallar', subtitle: 'Puanlama, kaptan, kadro kilidi ve sık sorulanlar', icon: 'help-buoy-outline', route: '/yardim', tone: 'muted' },
  ];

  const confirmSignOut = () => {
    Alert.alert('Çıkış Yap', 'Hesabından çıkmak istediğine emin misin?', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Çıkış Yap',
        style: 'destructive',
        onPress: async () => {
          setSigningOut(true);
          await deactivateCurrentPushToken();
          await signOut();
          setSigningOut(false);
        },
      },
    ]);
  };

  return (
    <Screen>
      <BrandHeader title="Dahası" subtitle="Oyuncular, ödüller, bildirimler ve hesabın" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={{ marginBottom: spacing.md }} onPress={() => router.push('/profil')} accessibilityLabel="Profilimi aç">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Avatar name={profile.full_name} uri={profile.avatar_url} size={56} highlight />
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={type.h3} numberOfLines={1}>{profile.full_name || 'Profilim'}</Text>
              <Text style={type.small} numberOfLines={1}>{profile.email}</Text>
              <View style={{ marginTop: 5 }}>
                <Badge label={roleLabel(profile.role)} tone={profile.role === 'admin' ? 'gold' : 'green'} size="sm" />
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.gold} />
          </View>
        </Card>

        {profile.role === 'admin' ? (
          <Card onPress={() => router.push('/admin')} accessibilityLabel="Yönetim Panelini aç" style={{ marginBottom: spacing.md, borderColor: 'rgba(216,180,90,0.5)', backgroundColor: '#1B2A21' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[styles.menuIcon, { backgroundColor: colors.gold }]}>
                <Ionicons name="settings-outline" size={21} color={colors.bgDeep} />
              </View>
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={[type.h3, { color: colors.goldSoft }]}>Yönetim Paneli</Text>
                <Text style={type.small}>Maçlar, istatistikler, onay, kullanıcılar ve sezon yönetimi</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.gold} />
            </View>
          </Card>
        ) : null}

        <Text style={[type.label, { marginBottom: spacing.xs, marginLeft: 4 }]}>LİG VE HESAP</Text>
        <Card padding={0} style={{ overflow: 'hidden', marginBottom: spacing.md }}>
          {items.map((item, index) => (
            <Card
              key={item.key}
              onPress={() => router.push(item.route as never)}
              accessibilityLabel={item.title}
              style={[styles.menuRow, index < items.length - 1 && styles.menuBorder]}
              padding={spacing.sm}
            >
              <View style={[styles.menuIcon, { backgroundColor: item.tone === 'gold' ? colors.goldBg : item.tone === 'green' ? colors.greenBg : item.tone === 'info' ? colors.infoBg : 'rgba(167,176,168,0.10)' }]}>
                <Ionicons name={item.icon} size={20} color={item.tone === 'gold' ? colors.gold : item.tone === 'green' ? colors.green : item.tone === 'info' ? colors.info : colors.muted} />
              </View>
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={type.h3}>{item.title}</Text>
                <Text style={type.small}>{item.subtitle}</Text>
              </View>
              {item.badge && item.badge > 0 ? (
                <View style={styles.countBadge}><Text style={styles.countBadgeText}>{item.badge > 99 ? '99+' : item.badge}</Text></View>
              ) : null}
              <Ionicons name="chevron-forward" size={18} color={colors.dim} style={{ marginLeft: 4 }} />
            </Card>
          ))}
        </Card>

        <Card onPress={confirmSignOut} accessibilityLabel="Çıkış yap" style={{ marginBottom: spacing.lg }} padding={spacing.sm}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={[styles.menuIcon, { backgroundColor: colors.dangerBg }]}>
              <Ionicons name="log-out-outline" size={20} color={colors.danger} />
            </View>
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <Text style={[type.h3, { color: colors.danger }]}>{signingOut ? 'Çıkış yapılıyor...' : 'Çıkış Yap'}</Text>
              <Text style={type.small}>Bu cihazdaki oturumunu kapat</Text>
            </View>
          </View>
        </Card>

        <View style={{ alignItems: 'center' }}>
          <Text style={styles.tagline}>Bir Takım. Yedi Seçim. Tek Şampiyon.</Text>
          <Text style={[type.small, { marginTop: 4, color: colors.dim }]}>Baklava United FC · Sürüm {Constants.expoConfig?.version ?? '1.0.0'}</Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  menuRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 0, borderWidth: 0, backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  menuBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  menuIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  countBadge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countBadgeText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 11, color: '#FFFFFF' },
  tagline: { fontFamily: font.displayBold, fontSize: 14, color: colors.goldSoft, fontStyle: 'italic' },
});
