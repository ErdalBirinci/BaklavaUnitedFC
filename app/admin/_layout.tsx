import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { LoadingState } from '@/components/ui';
import { colors } from '@/lib/theme';

export default function AdminLayout() {
  const { profile, loading } = useAuth();
  // Wait for the session and profile before deciding: on a cold deep link to
  // /admin the profile is still null while auth is restoring.
  if (loading) {
    return <LoadingState message="Yönetim paneli yükleniyor..." />;
  }
  if (!profile || profile.role !== 'admin' || profile.status !== 'active') {
    return <Redirect href="/(tabs)" />;
  }
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'slide_from_right',
      }}
    />
  );
}
