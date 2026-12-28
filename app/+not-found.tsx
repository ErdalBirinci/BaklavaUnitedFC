import React from 'react';
import { useRouter } from 'expo-router';
import { EmptyState, Screen } from '@/components/ui';

export default function NotFoundScreen() {
  const router = useRouter();
  return (
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <EmptyState
        icon="compass-outline"
        title="Sayfa bulunamadı"
        message="Aradığınız ekran kaldırılmış veya adres hatalı olabilir."
        actionLabel="Ana Sayfaya Dön"
        onAction={() => router.replace('/(tabs)')}
      />
    </Screen>
  );
}
