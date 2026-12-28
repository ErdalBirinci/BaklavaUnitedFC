import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { IconButton, Screen } from '@/components/ui';
import { colors, spacing, type } from '@/lib/theme';

export function AuthHeader({
  title,
  subtitle,
  backTo = '/(auth)/giris',
}: {
  title: string;
  subtitle?: string;
  backTo?: string;
}) {
  const router = useRouter();
  return (
    <View style={styles.header}>
      <IconButton
        icon="arrow-back"
        label="Geri dön"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace(backTo as never);
        }}
      />
      <View style={{ flex: 1, marginLeft: spacing.sm }}>
        <Text style={type.h1}>{title}</Text>
        {subtitle ? <Text style={[type.bodyMuted, { marginTop: 2 }]}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

export function AuthScaffold({
  children,
  center = false,
}: {
  children: React.ReactNode;
  center?: boolean;
}) {
  return (
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <LinearGradient
        colors={['rgba(216,180,90,0.10)', 'rgba(57,216,120,0.04)', 'rgba(11,17,13,0)']}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[styles.content, center && styles.centered]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
        >
          <View style={styles.inner}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xl },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.xl },
  centered: { justifyContent: 'center' },
  inner: { width: '100%', maxWidth: 520, alignSelf: 'center' },
});
