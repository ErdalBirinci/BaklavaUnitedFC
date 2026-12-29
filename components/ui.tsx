import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardTypeOptions,
  Modal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, font, radius, shadow, spacing, type } from '@/lib/theme';
import { getInitials } from '@/lib/format';
import type { Tone } from '@/lib/types';
import { Crest } from '@/components/Crest';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export type { Tone } from '@/lib/types';

const TONE_COLORS: Record<Tone, { fg: string; bg: string; border: string }> = {
  gold: { fg: colors.gold, bg: colors.goldBg, border: 'rgba(216,180,90,0.35)' },
  green: { fg: colors.green, bg: colors.greenBg, border: 'rgba(57,216,120,0.35)' },
  muted: { fg: colors.muted, bg: 'rgba(167,176,168,0.10)', border: 'rgba(167,176,168,0.25)' },
  danger: { fg: colors.danger, bg: colors.dangerBg, border: 'rgba(255,111,111,0.35)' },
  warning: { fg: colors.warning, bg: colors.warningBg, border: 'rgba(242,184,75,0.35)' },
  info: { fg: colors.info, bg: colors.infoBg, border: 'rgba(116,201,255,0.35)' },
};

function tapHaptic(style: 'light' | 'medium' = 'light') {
  Haptics.impactAsync(style === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function Screen({
  children,
  style,
  edges = ['top', 'left', 'right'],
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  edges?: Edge[];
}) {
  return (
    <SafeAreaView edges={edges} style={[styles.screen, style]}>
      {children}
    </SafeAreaView>
  );
}

export function StackHeader({
  title,
  subtitle,
  right,
  fallback = '/(tabs)/daha-fazla',
  onBack,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  fallback?: string;
  onBack?: () => void;
}) {
  const router = useRouter();
  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace(fallback as never);
  };
  return (
    <View style={styles.stackHeader}>
      <Pressable onPress={handleBack} hitSlop={10} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Geri dön">
        <Ionicons name="arrow-back" size={22} color={colors.text} />
      </Pressable>
      <View style={{ flex: 1, marginLeft: spacing.sm }}>
        <Text style={type.h2} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={type.small} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={{ marginLeft: spacing.sm }}>{right}</View> : null}
    </View>
  );
}

export function BrandHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.brandHeader}>
      <Crest size={46} />
      <View style={{ flex: 1, marginLeft: spacing.sm }}>
        <Text style={styles.brandOverline}>BAKLAVA UNITED FC</Text>
        <Text style={styles.brandTitle} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={type.small} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={styles.brandRight}>{right}</View> : null}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
  padding = spacing.md,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padding?: number;
  accessibilityLabel?: string;
}) {
  const baseStyle: StyleProp<ViewStyle> = [styles.card, { padding }, style];
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [baseStyle, pressed && { opacity: 0.86, transform: [{ scale: 0.995 }] }]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={baseStyle}>{children}</View>;
}

export function GradientCard({
  children,
  style,
  colors: gradientColors = ['#1D3627', '#111C15', '#0B130E'],
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  colors?: [string, string, ...string[]];
}) {
  return (
    <LinearGradient colors={gradientColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.gradientCard, style]}>
      {children}
    </LinearGradient>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'goldOutline';

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  size = 'md',
  fullWidth = true,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const isDisabled = disabled || loading;
  const palette: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: colors.gold, fg: colors.bgDeep, border: colors.gold },
    secondary: { bg: colors.surfaceHigh, fg: colors.text, border: colors.border },
    ghost: { bg: 'transparent', fg: colors.gold, border: 'transparent' },
    danger: { bg: colors.dangerBg, fg: colors.danger, border: 'rgba(255,111,111,0.4)' },
    goldOutline: { bg: colors.goldBg, fg: colors.gold, border: 'rgba(216,180,90,0.55)' },
  };
  const p = palette[variant];
  return (
    <Pressable
      onPress={() => {
        if (isDisabled) return;
        tapHaptic(size === 'md' ? 'medium' : 'light');
        onPress?.();
      }}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        size === 'sm' && styles.buttonSm,
        { backgroundColor: p.bg, borderColor: p.border, opacity: isDisabled ? 0.45 : pressed ? 0.82 : 1 },
        !fullWidth && { alignSelf: 'flex-start' },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={p.fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={p.fg} style={{ marginRight: spacing.xs }} /> : null}
          <Text style={[type.button, { color: p.fg, fontSize: size === 'sm' ? 13 : 15 }]} numberOfLines={1}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  badge,
  label,
  variant = 'surface',
  size = 42,
  disabled = false,
}: {
  icon: IconName;
  onPress?: () => void;
  badge?: number;
  label: string;
  variant?: 'surface' | 'ghost' | 'gold';
  size?: number;
  disabled?: boolean;
}) {
  const bg = variant === 'gold' ? colors.gold : variant === 'ghost' ? 'transparent' : colors.surfaceHigh;
  const fg = variant === 'gold' ? colors.bgDeep : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
      ]}
    >
      <Ionicons name={icon} size={size * 0.48} color={fg} />
      {badge && badge > 0 ? (
        <View style={styles.iconBadge}>
          <Text style={styles.iconBadgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function Avatar({
  name,
  uri,
  size = 44,
  highlight = false,
}: {
  name: string | null | undefined;
  uri?: string | null;
  size?: number;
  highlight?: boolean;
}) {
  const initials = getInitials(name);
  if (uri) {
    return (
      <ExpoImage
        source={{ uri }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceHigh }}
        contentFit="cover"
        transition={150}
        accessibilityLabel={name ? `${name} profil fotoğrafı` : 'Profil fotoğrafı'}
      />
    );
  }
  return (
    <View
      style={[
        styles.avatarFallback,
        { width: size, height: size, borderRadius: size / 2, borderColor: highlight ? colors.gold : colors.border },
      ]}
    >
      <Text style={{ fontFamily: font.bodyMedium, fontWeight: '700', color: highlight ? colors.gold : colors.text, fontSize: size * 0.36 }}>
        {initials}
      </Text>
    </View>
  );
}

export function PlayerAvatar({
  name,
  photoUrl,
  jersey,
  size = 44,
}: {
  name: string;
  photoUrl?: string | null;
  jersey?: number | null;
  size?: number;
}) {
  if (photoUrl) {
    return (
      <ExpoImage
        source={{ uri: photoUrl }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceHigh }}
        contentFit="cover"
        transition={150}
        accessibilityLabel={`${name} fotoğrafı`}
      />
    );
  }
  return (
    <View style={[styles.playerAvatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={{ fontFamily: font.displayBold, fontSize: size * 0.36, color: colors.gold }}>
        {jersey ?? getInitials(name)}
      </Text>
    </View>
  );
}

export function Badge({
  label,
  tone = 'muted',
  icon,
  size = 'md',
}: {
  label: string;
  tone?: Tone;
  icon?: IconName;
  size?: 'sm' | 'md';
}) {
  const palette = TONE_COLORS[tone];
  return (
    <View
      style={[
        styles.badge,
        size === 'sm' && styles.badgeSm,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      {icon ? <Ionicons name={icon} size={size === 'sm' ? 11 : 13} color={palette.fg} style={{ marginRight: 4 }} /> : null}
      <Text style={{ fontFamily: font.bodyMedium, fontWeight: '700', fontSize: size === 'sm' ? 10.5 : 12, color: palette.fg, letterSpacing: 0.2 }}>
        {label}
      </Text>
    </View>
  );
}

export function SectionTitle({
  title,
  subtitle,
  actionLabel,
  onAction,
  style,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.sectionTitle, style]}>
      <View style={{ flex: 1 }}>
        <Text style={type.h3}>{title}</Text>
        {subtitle ? <Text style={[type.small, { marginTop: 2 }]}>{subtitle}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button" accessibilityLabel={actionLabel}>
          <Text style={styles.linkText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Input({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  helper,
  secure = false,
  multiline = false,
  keyboardType,
  autoCapitalize = 'none',
  icon,
  editable = true,
  maxLength,
  numberOfLines,
  style,
  containerStyle,
  inputStyle,
  onBlur,
  onSubmitEditing,
  returnKeyType,
  autoComplete,
  textContentType,
}: {
  label?: string;
  value: string;
  onChangeText?: (text: string) => void;
  placeholder?: string;
  error?: string | null;
  helper?: string;
  secure?: boolean;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: TextInputProps['autoCapitalize'];
  icon?: IconName;
  editable?: boolean;
  maxLength?: number;
  numberOfLines?: number;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  onBlur?: TextInputProps['onBlur'];
  onSubmitEditing?: TextInputProps['onSubmitEditing'];
  returnKeyType?: TextInputProps['returnKeyType'];
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
}) {
  const [hidden, setHidden] = useState(true);
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.inputWrap, style, containerStyle]}>
      {label ? <Text style={styles.inputLabel}>{label}</Text> : null}
      <View
        style={[
          styles.inputBox,
          multiline && { minHeight: 96, alignItems: 'flex-start', paddingTop: spacing.sm },
          focused && { borderColor: colors.gold },
          !!error && { borderColor: colors.danger },
          !editable && { opacity: 0.6 },
        ]}
      >
        {icon ? <Ionicons name={icon} size={18} color={colors.muted} style={{ marginRight: spacing.xs, marginTop: multiline ? 3 : 0 }} /> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.dim}
          secureTextEntry={secure && hidden}
          multiline={multiline}
          editable={editable}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          maxLength={maxLength}
          numberOfLines={numberOfLines}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          autoComplete={autoComplete}
          textContentType={textContentType}
          style={[styles.input, multiline && { textAlignVertical: 'top', minHeight: 78 }, inputStyle]}
          accessibilityLabel={label ?? placeholder}
        />
        {secure ? (
          <Pressable
            onPress={() => setHidden((prev) => !prev)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Şifreyi göster' : 'Şifreyi gizle'}
            style={{ padding: 4 }}
          >
            <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={19} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.inputError}>{error}</Text> : helper ? <Text style={styles.inputHelper}>{helper}</Text> : null}
    </View>
  );
}

export function LoadingState({ message = 'Yükleniyor...' }: { message?: string }) {
  return (
    <View style={styles.centerState}>
      <ActivityIndicator color={colors.gold} size="large" />
      <Text style={[type.bodyMuted, { marginTop: spacing.sm }]}>{message}</Text>
    </View>
  );
}

/** Simple animated placeholder block used by skeleton screens. */
export function SkeletonBlock({ width = '100%', height = 16, radius: blockRadius = 8, style }: { width?: number | `${number}%`; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const opacity = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.85, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[{ width, height, borderRadius: blockRadius, backgroundColor: colors.surfaceHigh, opacity }, style]} />;
}

/** Skeleton cards for list/detail screens while cached data is loading. */
export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs }} accessibilityLabel="İçerik yükleniyor">
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={[styles.card, { padding: spacing.md, marginBottom: spacing.md }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <SkeletonBlock width={44} height={44} radius={22} />
            <View style={{ flex: 1, marginLeft: spacing.sm }}>
              <SkeletonBlock width="58%" height={15} />
              <SkeletonBlock width="38%" height={12} style={{ marginTop: 8 }} />
            </View>
            <SkeletonBlock width={52} height={24} radius={12} />
          </View>
          <SkeletonBlock width="100%" height={12} style={{ marginTop: spacing.md }} />
          <SkeletonBlock width="82%" height={12} style={{ marginTop: 8 }} />
          {index === 0 ? <SkeletonBlock width="100%" height={120} radius={16} style={{ marginTop: spacing.md }} /> : null}
        </View>
      ))}
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
  retryLabel = 'Tekrar Dene',
  compact = false,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
}) {
  return (
    <View style={[styles.centerState, compact && { paddingVertical: spacing.lg }]}>
      <Ionicons name="cloud-offline-outline" size={compact ? 30 : 42} color={colors.danger} />
      <Text style={[type.body, { textAlign: 'center', marginTop: spacing.sm }]}>{message}</Text>
      {onRetry ? (
        <Button title={retryLabel} onPress={onRetry} variant="secondary" icon="refresh" size="sm" fullWidth={false} style={{ marginTop: spacing.md }} />
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon = 'file-tray-outline',
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.centerState}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={colors.gold} />
      </View>
      <Text style={[type.h3, { textAlign: 'center', marginTop: spacing.md }]}>{title}</Text>
      {message ? <Text style={[type.bodyMuted, { textAlign: 'center', marginTop: spacing.xs }]}>{message}</Text> : null}
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} size="sm" fullWidth={false} style={{ marginTop: spacing.md }} /> : null}
    </View>
  );
}

export function OfflineNotice({ message = 'Çevrimdışı görüntüleniyor. Kayıtlı son veriler gösteriliyor.' }: { message?: string }) {
  return (
    <View style={styles.offline}>
      <Ionicons name="cloud-offline-outline" size={15} color={colors.warning} />
      <Text style={{ flex: 1, marginLeft: spacing.xs, color: colors.warning, fontSize: 12, lineHeight: 17, fontFamily: font.body }}>
        {message}
      </Text>
    </View>
  );
}

export function Notice({
  tone = 'info',
  icon = 'information-circle-outline',
  title,
  message,
  actionLabel,
  onAction,
}: {
  tone?: Tone;
  icon?: IconName;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const palette = TONE_COLORS[tone];
  return (
    <View style={[styles.notice, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Ionicons name={icon} size={20} color={palette.fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, marginLeft: spacing.sm }}>
        {title ? <Text style={[type.h3, { color: palette.fg, marginBottom: 2 }]}>{title}</Text> : null}
        <Text style={[type.bodyMuted, { color: colors.text }]}>{message}</Text>
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} hitSlop={8} style={{ marginTop: spacing.xs }} accessibilityRole="button" accessibilityLabel={actionLabel}>
            <Text style={[styles.linkText, { color: palette.fg }]}>{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: Array<{ label: string; value: T }>;
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.segmented, style]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => {
              if (!active) tapHaptic('light');
              onChange(option.value);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.label}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && { color: colors.bgDeep }]} numberOfLines={1}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  disabled = false,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => {
        if (disabled) return;
        tapHaptic('light');
        onPress?.();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.chip,
        selected && { backgroundColor: colors.gold, borderColor: colors.gold },
        disabled && { opacity: 0.4 },
        pressed && !disabled && { opacity: 0.8 },
      ]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? colors.bgDeep : colors.muted} style={{ marginRight: 4 }} /> : null}
      <Text style={[styles.chipText, selected && { color: colors.bgDeep }]}>{label}</Text>
    </Pressable>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tone = 'gold',
  icon,
  style,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = TONE_COLORS[tone];
  return (
    <View style={[styles.statTile, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {icon ? <Ionicons name={icon} size={14} color={palette.fg} style={{ marginRight: 5 }} /> : null}
        <Text style={[type.label, { flex: 1, lineHeight: 15 }]} numberOfLines={2}>{label}</Text>
      </View>
      <Text style={[type.statistic, { color: palette.fg, marginTop: spacing.xs }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint ? <Text style={[type.small, { lineHeight: 16 }]} numberOfLines={2}>{hint}</Text> : null}
    </View>
  );
}

export function ProgressBar({ value, max, height = 8 }: { value: number; max: number; height?: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <View style={{ height, borderRadius: radius.pill, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
      <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: pct >= 1 ? colors.green : colors.gold, borderRadius: radius.pill }} />
    </View>
  );
}

export function ToggleRow({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs }}>
      <View style={{ flex: 1, marginRight: spacing.sm }}>
        <Text style={type.body}>{label}</Text>
        {description ? <Text style={[type.small, { marginTop: 2 }]}>{description}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.surfaceHigh, true: 'rgba(57,216,120,0.55)' }}
        thumbColor={value ? colors.green : colors.muted}
        accessibilityLabel={label}
      />
    </View>
  );
}

export interface SelectOption<T extends string = string> {
  label: string;
  value: T;
  description?: string;
}

export function SelectField<T extends string = string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Seçiniz',
  error,
  helper,
  disabled = false,
}: {
  label?: string;
  value: T | null;
  options: Array<SelectOption<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  error?: string | null;
  helper?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  return (
    <View style={styles.inputWrap}>
      {label ? <Text style={styles.inputLabel}>{label}</Text> : null}
      <Pressable
        onPress={() => !disabled && setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label ? `${label}: ${selected?.label ?? placeholder}` : placeholder}
        style={[styles.inputBox, !!error && { borderColor: colors.danger }, disabled && { opacity: 0.5 }]}
      >
        <Text style={[type.body, { flex: 1 }, !selected && { color: colors.dim }]} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      {error ? <Text style={styles.inputError}>{error}</Text> : helper ? <Text style={styles.inputHelper}>{helper}</Text> : null}
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.modalSheet} onPress={() => undefined}>
            <View style={styles.modalHandle} />
            {label ? <Text style={[type.h3, { marginBottom: spacing.sm }]}>{label}</Text> : null}
            <ScrollView style={{ maxHeight: 400 }} keyboardShouldPersistTaps="handled">
              {options.length === 0 ? <Text style={type.bodyMuted}>Seçenek bulunamadı.</Text> : null}
              {options.map((option) => {
                const active = option.value === value;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={option.label}
                    style={[styles.selectOption, active && { backgroundColor: colors.goldBg }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, active && { color: colors.gold, fontFamily: font.bodyMedium, fontWeight: '700' }]}>{option.label}</Text>
                      {option.description ? <Text style={type.small}>{option.description}</Text> : null}
                    </View>
                    {active ? <Ionicons name="checkmark-circle" size={20} color={colors.gold} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

export function SheetModal({
  visible,
  title,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Pencereyi kapat" />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md }}>
            <Text style={[type.h2, { flex: 1 }]}>{title}</Text>
            <IconButton icon="close" onPress={onClose} label="Kapat" variant="ghost" size={36} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingTop: spacing.md }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function Stepper({
  value,
  onChange,
  min = 0,
  max = 20,
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.stepper, disabled && { opacity: 0.45 }]}>
      <Pressable
        onPress={() => {
          if (value > min) {
            tapHaptic('light');
            onChange(value - 1);
          }
        }}
        disabled={disabled || value <= min}
        style={styles.stepperButton}
        accessibilityRole="button"
        accessibilityLabel="Azalt"
      >
        <Ionicons name="remove" size={20} color={colors.text} />
      </Pressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <Pressable
        onPress={() => {
          if (value < max) {
            tapHaptic('light');
            onChange(value + 1);
          }
        }}
        disabled={disabled || value >= max}
        style={styles.stepperButton}
        accessibilityRole="button"
        accessibilityLabel="Artır"
      >
        <Ionicons name="add" size={20} color={colors.text} />
      </Pressable>
    </View>
  );
}

export function PillTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ label: string; value: T; count?: number }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs, paddingVertical: 2 }}>
      {options.map((option) => (
        <Chip
          key={option.value}
          label={option.count === undefined ? option.label : `${option.label} (${option.count})`}
          selected={option.value === value}
          onPress={() => onChange(option.value)}
        />
      ))}
    </ScrollView>
  );
}

export function KeyValueRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.kvRow}>
      <Text style={[type.bodyMuted, { flex: 1 }]}>{label}</Text>
      <Text style={[type.body, strong && { color: colors.gold, fontFamily: font.bodyMedium, fontWeight: '700' }, { textAlign: 'right', flexShrink: 1, marginLeft: spacing.sm }]}>
        {value}
      </Text>
    </View>
  );
}

export function useToneColors(tone: Tone) {
  return useMemo(() => TONE_COLORS[tone], [tone]);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  stackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  brandOverline: {
    fontFamily: font.bodyMedium,
    fontWeight: '700',
    fontSize: 10.5,
    letterSpacing: 1.7,
    color: colors.gold,
    marginBottom: 1,
  },
  brandTitle: { fontFamily: font.displayBold, fontSize: 21, lineHeight: 26, color: colors.text },
  brandRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow,
  },
  gradientCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.34)',
    overflow: 'hidden',
    ...shadow,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  buttonSm: { minHeight: 38, paddingHorizontal: spacing.sm, borderRadius: radius.sm },
  iconButton: { alignItems: 'center', justifyContent: 'center' },
  iconBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  iconBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800', fontFamily: font.bodyMedium },
  avatarFallback: {
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerAvatar: {
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeSm: { paddingHorizontal: 7, paddingVertical: 3 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm, marginTop: spacing.xs },
  linkText: { color: colors.gold, fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 13 },
  inputWrap: { marginBottom: spacing.sm },
  inputLabel: { ...type.label, marginBottom: 6 },
  inputBox: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
    fontFamily: font.body,
    paddingVertical: 10,
  },
  inputError: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 5, fontFamily: font.body },
  inputHelper: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 5, fontFamily: font.body },
  centerState: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.goldBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.warningBg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(242,184,75,0.3)',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
  },
  notice: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    gap: 4,
  },
  segment: { flex: 1, minHeight: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs },
  segmentActive: { backgroundColor: colors.gold },
  segmentText: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 13, color: colors.muted },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    minHeight: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
  },
  chipText: { fontFamily: font.bodyMedium, fontWeight: '600', fontSize: 12.5, color: colors.muted },
  statTile: {
    flex: 1,
    minWidth: 100,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    maxHeight: '88%',
  },
  modalHandle: { width: 42, height: 4, borderRadius: 2, backgroundColor: colors.dim, alignSelf: 'center', marginBottom: spacing.md },
  selectOption: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  stepperButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { minWidth: 28, textAlign: 'center', color: colors.text, fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 16 },
  kvRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 7 },
});
