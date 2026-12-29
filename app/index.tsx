import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { LoadingState, Screen } from '@/components/ui';

export default function Index() {
  const { loading, session, profile, profileError } = useAuth();

  if (loading) {
    return (
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <LoadingState message="Baklava United FC hazırlanıyor..." />
      </Screen>
    );
  }
  if (!session) return <Redirect href="/(auth)/giris" />;
  if (!profile) {
    if (profileError) return null;
    return (
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <LoadingState message="Profil yükleniyor..." />
      </Screen>
    );
  }
  if (profile.status === 'deactivated') return <Redirect href="/(auth)/devre-disi" />;
  if (profile.role === 'invited') return <Redirect href="/(auth)/giris" />;
  return <Redirect href="/(tabs)" />;
}
