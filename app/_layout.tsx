import React, { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { NotificationProvider } from '@/context/NotificationContext';
import { InAppBanner } from '@/components/InAppBanner';
import { Crest } from '@/components/Crest';
import { Button, ErrorState, Screen } from '@/components/ui';
import { isSupabaseConfigured } from '@/lib/supabase';
import { colors, spacing, type } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NotificationProvider>
          <RootNavigator />
        </NotificationProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { session, profile, loading, profileError, refreshProfile, signOut } = useAuth();
  const segments = useSegments() as string[];
  const router = useRouter();

  useEffect(() => {
    if (Platform.OS === 'android') {
      SystemUI.setBackgroundColorAsync(colors.bg).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(() => undefined);
  }, [loading]);

  useEffect(() => {
    if (loading || !isSupabaseConfigured) return;

    const inAuthGroup = segments[0] === '(auth)';
    const authScreen = inAuthGroup ? (segments[1] as string | undefined) : undefined;
    const isPasswordReset = authScreen === 'sifre-sifirla';
    const isDeactivatedRoute = inAuthGroup && authScreen === 'devre-disi';
    const isAdminRoute = segments[0] === 'admin';
    let target: string | null = null;

    if (!session) {
      if (!inAuthGroup || authScreen === 'davet' || authScreen === 'devre-disi') {
        target = '/(auth)/giris';
      }
    } else if (!profile) {
      return;
    } else if (profile.status === 'deactivated') {
      if (!isDeactivatedRoute) target = '/(auth)/devre-disi';
    } else if (profile.role === 'invited') {
      const allowed = inAuthGroup && (authScreen === 'davet' || authScreen === 'eposta-dogrula' || isPasswordReset);
      if (!allowed) target = '/(auth)/davet';
    } else {
      if (inAuthGroup && !isPasswordReset) {
        target = '/(tabs)';
      } else if (isAdminRoute && profile.role !== 'admin') {
        target = '/(tabs)';
      }
    }

    if (target) {
      router.replace(target as never);
    }
  }, [loading, session, profile, segments, router]);

  useEffect(() => {
    if (isSupabaseConfigured) return;
    SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar style="light" />
        <View style={styles.centered}>
          <Crest size={110} />
          <Text style={[type.h2, { marginTop: spacing.lg, textAlign: 'center' }]}>Uygulama yapılandırması gerekli</Text>
          <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.sm }]}>
            Sunucu bağlantı bilgileri tanımlı değil. Proje klasöründeki .env dosyasına Supabase adresini ve genel anahtarı ekleyin.
          </Text>
        </View>
      </Screen>
    );
  }

  if (session && !profile && profileError && !loading) {
    return (
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar style="light" />
        <View style={styles.centered}>
          <Crest size={96} />
          <View style={{ height: spacing.lg }} />
          <ErrorState
            message={profileError}
            onRetry={() => {
              refreshProfile().catch(() => undefined);
            }}
          />
          <Button title="Çıkış Yap" variant="ghost" icon="log-out-outline" onPress={() => signOut().catch(() => undefined)} />
        </View>
      </Screen>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ animation: 'fade' }} />
        <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="admin" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="+not-found" />
      </Stack>
      {session && profile && profile.status === 'active' && profile.role !== 'invited' ? <InAppBanner /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
});
