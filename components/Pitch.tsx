import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Position } from '@/lib/types';
import { POSITION_ORDER, formatPoints, positionLabel } from '@/lib/format';
import { SQUAD_TARGET_FORMATION } from '@/lib/fantasy';
import { PlayerAvatar } from '@/components/ui';

const ROW_ORDER: Position[] = ['GK', 'DEF', 'MID', 'FWD'];

/** Keeps short abbreviations like "Hasan Ç." readable instead of showing only "Ç.". */
function pitchDisplayName(player: PitchPlayer): string {
  const shortName = player.short_name?.trim();
  if (shortName) return shortName;
  const parts = player.full_name.trim().split(/\s+/);
  if (parts.length <= 1) return player.full_name;
  const last = parts[parts.length - 1];
  if (last.endsWith('.') && parts.length >= 2) return parts.slice(-2).join(' ');
  return last;
}

export interface PitchPlayer {
  id: string;
  full_name: string;
  short_name?: string | null;
  jersey_number: number | null;
  position: Position;
  photo_url?: string | null;
}

function PlayerChip({
  player,
  isCaptain,
  editable,
  captainEditable,
  onRemove,
  onCaptain,
  onOpen,
  hasPoints,
  points,
  shared,
  highlightLabel,
}: {
  player: PitchPlayer;
  isCaptain: boolean;
  editable: boolean;
  captainEditable: boolean;
  onRemove: (id: string) => void;
  onCaptain: (id: string) => void;
  onOpen: (id: string) => void;
  hasPoints: boolean;
  points: number | null;
  shared: boolean;
  highlightLabel: string;
}) {
  const displayName = pitchDisplayName(player);
  const canPickCaptain = editable || captainEditable;
  return (
    <View style={[styles.chip, isCaptain && styles.chipCaptain, shared && styles.chipShared]}>
      <View style={styles.chipTop}>
        <Text style={styles.jersey}>{player.jersey_number ?? '—'}</Text>
        {canPickCaptain ? (
          <Pressable
            onPress={() => onCaptain(player.id)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={isCaptain ? `Kaptan: ${player.full_name}` : `Kaptan yap: ${player.full_name}`}
            style={[styles.captainButton, isCaptain && styles.captainButtonActive]}
          >
            <Ionicons name={isCaptain ? 'star' : 'star-outline'} size={14} color={isCaptain ? colors.bgDeep : colors.gold} />
          </Pressable>
        ) : isCaptain ? (
          <View style={[styles.captainButton, styles.captainButtonActive]}>
            <Ionicons name="star" size={14} color={colors.bgDeep} />
          </View>
        ) : null}
      </View>
      <Pressable onPress={() => onOpen(player.id)} accessibilityRole="button" accessibilityLabel={`${player.full_name} profili`} style={styles.chipBody}>
        <PlayerAvatar name={player.full_name} photoUrl={player.photo_url} jersey={player.jersey_number} size={28} />
        <Text style={styles.chipName} numberOfLines={1}>{displayName}</Text>
        <Text style={styles.chipPos} numberOfLines={1}>{positionLabel(player.position)}</Text>
      </Pressable>
      {isCaptain ? (
        <View style={styles.captainTagRow}>
          <Ionicons name="star" size={8} color={colors.gold} />
          <Text style={styles.captainTag}>KAPTAN</Text>
        </View>
      ) : null}
      {shared ? (
        <View style={styles.sharedTag}>
          <Text style={styles.sharedTagText} numberOfLines={1}>{highlightLabel}</Text>
        </View>
      ) : null}
      {hasPoints ? (
        <View style={styles.pointsBadge}>
          <Text style={styles.pointsText}>{formatPoints(points ?? 0)} P</Text>
        </View>
      ) : null}
      {editable ? (
        <Pressable
          onPress={() => onRemove(player.id)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={`${player.full_name} oyuncusunu kadrodan çıkar`}
          style={styles.removeButton}
        >
          <Ionicons name="close" size={12} color={colors.danger} />
          <Text style={styles.removeText}>Çıkar</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function EmptySlot({ position }: { position: Position }) {
  return (
    <View style={styles.emptySlot} accessibilityLabel={`Boş ${positionLabel(position)} yuvası`}>
      <View style={styles.emptySlotCircle}>
        <Ionicons name="shirt-outline" size={14} color="rgba(246,245,238,0.36)" />
      </View>
      <Text style={styles.emptySlotText}>Boş</Text>
    </View>
  );
}

export function Pitch({
  players,
  captainId,
  editable,
  onRemove,
  onCaptain,
  onOpen,
  captainEditable = false,
  scores,
  celebrate = false,
  highlightIds,
  highlightLabel = 'Ortak',
  emptyMessage = 'Aşağıdaki havuzdan 7 futbolcu seçerek takımını kur.',
}: {
  players: PitchPlayer[];
  captainId: string | null;
  editable: boolean;
  onRemove: (id: string) => void;
  onCaptain: (id: string) => void;
  onOpen: (id: string) => void;
  captainEditable?: boolean;
  scores?: Record<string, number | null | undefined> | null;
  celebrate?: boolean;
  highlightIds?: string[];
  highlightLabel?: string;
  emptyMessage?: string;
}) {
  const glow = useRef(new Animated.Value(0)).current;
  const shared = useMemo(() => new Set(highlightIds ?? []), [highlightIds]);

  useEffect(() => {
    if (!celebrate) {
      glow.setValue(0);
      return;
    }
    const animation = Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 420, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0.85, duration: 240, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 520, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [celebrate, glow]);

  const sorted = [...players].sort((a, b) => POSITION_ORDER[a.position] - POSITION_ORDER[b.position]);
  const missing = Math.max(0, 7 - players.length);

  let placeholdersLeft = missing;
  const rows = ROW_ORDER.map((position) => {
    const rowPlayers = sorted.filter((player) => player.position === position);
    let placeholders = 0;
    if (players.length > 0 && placeholdersLeft > 0) {
      placeholders = Math.min(placeholdersLeft, Math.max(0, SQUAD_TARGET_FORMATION[position] - rowPlayers.length));
      placeholdersLeft -= placeholders;
    }
    return { position, players: rowPlayers, placeholders };
  }).filter((row) => row.players.length > 0 || row.placeholders > 0);

  const hasScores = Boolean(scores && Object.keys(scores).length > 0);

  return (
    <LinearGradient colors={['#1B5637', '#123B26', '#0B2719']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.pitch}>
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 300 420" preserveAspectRatio="none" pointerEvents="none">
        <Rect x="10" y="10" width="280" height="400" fill="none" stroke={colors.text} strokeWidth="2" opacity={0.28} />
        <Line x1="10" y1="210" x2="290" y2="210" stroke={colors.text} strokeWidth="2" opacity={0.28} />
        <Circle cx="150" cy="210" r="38" fill="none" stroke={colors.text} strokeWidth="2" opacity={0.28} />
        <Circle cx="150" cy="210" r="3" fill={colors.text} opacity={0.32} />
        <Rect x="85" y="10" width="130" height="58" fill="none" stroke={colors.text} strokeWidth="2" opacity={0.25} />
        <Rect x="85" y="352" width="130" height="58" fill="none" stroke={colors.text} strokeWidth="2" opacity={0.25} />
        <Rect x="118" y="10" width="64" height="24" fill="none" stroke={colors.text} strokeWidth="2" opacity={0.25} />
        <Rect x="118" y="386" width="64" height="24" fill="none" stroke={colors.text} strokeWidth="2" opacity={0.25} />
      </Svg>

      {celebrate ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.celebrationGlow, { opacity: glow }]}
        >
          <View style={styles.celebrationBadge}>
            <Ionicons name="checkmark-circle" size={16} color={colors.bgDeep} />
            <Text style={styles.celebrationText}>Kadron hazır</Text>
          </View>
        </Animated.View>
      ) : null}

      <View style={styles.rows}>
        {rows.length === 0 ? (
          <View style={styles.emptyPitch}>
            <View style={styles.emptyIcon}>
              <Ionicons name="shirt-outline" size={30} color={colors.gold} />
            </View>
            <Text style={styles.emptyTitle}>Saha boş</Text>
            <Text style={styles.emptyText}>{emptyMessage}</Text>
          </View>
        ) : (
          rows.map((row) => (
            <View key={row.position} style={styles.row}>
              <View style={styles.rowLabelWrap}>
                <Text style={styles.rowLabel}>{positionLabel(row.position)}</Text>
              </View>
              <View style={styles.rowPlayers}>
                {row.players.map((player) => {
                  const hasPoints = hasScores && scores !== null && scores !== undefined && Object.prototype.hasOwnProperty.call(scores, player.id);
                  return (
                    <PlayerChip
                      key={player.id}
                      player={player}
                      isCaptain={captainId === player.id}
                      editable={editable}
                      captainEditable={captainEditable}
                      onRemove={onRemove}
                      onCaptain={onCaptain}
                      onOpen={onOpen}
                      hasPoints={hasPoints}
                      points={hasPoints ? Number(scores?.[player.id] ?? 0) : null}
                      shared={shared.has(player.id)}
                      highlightLabel={highlightLabel}
                    />
                  );
                })}
                {Array.from({ length: row.placeholders }).map((_, index) => (
                  <EmptySlot key={`empty-${row.position}-${index}`} position={row.position} />
                ))}
              </View>
            </View>
          ))
        )}
        {players.length > 0 && missing > 0 ? (
          <View style={styles.missingRow}>
            <Ionicons name="add-circle-outline" size={16} color={colors.goldSoft} />
            <Text style={styles.missingText}>{missing} futbolcu daha seçerek kadronu tamamla</Text>
          </View>
        ) : null}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  pitch: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(57,216,120,0.35)',
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.sm,
    minHeight: 430,
    overflow: 'hidden',
  },
  celebrationGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.xl,
    borderWidth: 3,
    borderColor: colors.gold,
    backgroundColor: 'rgba(216,180,90,0.10)',
    alignItems: 'center',
    paddingTop: spacing.xs,
    zIndex: 2,
  },
  celebrationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.gold,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  celebrationText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 12.5, color: colors.bgDeep },
  rows: { flex: 1, justifyContent: 'space-around', gap: spacing.xs },
  emptyPitch: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(7,16,11,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  emptyTitle: { ...type.h3, color: colors.goldSoft, fontFamily: font.displayBold },
  emptyText: { ...type.small, textAlign: 'center', color: colors.text, marginTop: 4, opacity: 0.85 },
  row: { alignItems: 'center' },
  rowLabelWrap: {
    backgroundColor: 'rgba(7,16,11,0.45)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 4,
  },
  rowLabel: { fontFamily: font.bodyMedium, fontSize: 9.5, letterSpacing: 0.9, color: 'rgba(246,245,238,0.78)', textTransform: 'uppercase' },
  rowPlayers: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 5, width: '100%' },
  chip: {
    width: 78,
    minHeight: 100,
    borderRadius: radius.md,
    backgroundColor: 'rgba(7,16,11,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.36)',
    paddingHorizontal: 3,
    paddingTop: 3,
    paddingBottom: 5,
    alignItems: 'center',
  },
  chipCaptain: { borderColor: colors.gold, backgroundColor: 'rgba(31,43,22,0.96)' },
  chipShared: { borderColor: colors.green, borderWidth: 2 },
  chipTop: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 },
  jersey: { fontFamily: font.displayBold, fontSize: 12, color: colors.goldSoft, minWidth: 22, textAlign: 'left', paddingLeft: 2 },
  captainButton: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captainButtonActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipBody: { alignItems: 'center' },
  chipName: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 11.5, lineHeight: 14, color: colors.text, textAlign: 'center', marginTop: 2 },
  chipPos: { fontFamily: font.body, fontSize: 9.5, lineHeight: 12, color: 'rgba(246,245,238,0.72)', textAlign: 'center' },
  captainTagRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 2 },
  captainTag: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 8, letterSpacing: 0.6, color: colors.gold },
  sharedTag: {
    marginTop: 2,
    backgroundColor: colors.greenBg,
    borderRadius: radius.pill,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  sharedTagText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 8, color: colors.green },
  pointsBadge: {
    marginTop: 3,
    backgroundColor: colors.goldBg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.35)',
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  pointsText: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 10.5, color: colors.goldSoft },
  removeButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 3, paddingVertical: 2, paddingHorizontal: 4, minHeight: 20 },
  removeText: { fontFamily: font.bodyMedium, fontSize: 10, color: colors.danger, marginLeft: 1, fontWeight: '700' },
  emptySlot: {
    width: 78,
    minHeight: 88,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(246,245,238,0.22)',
    backgroundColor: 'rgba(7,16,11,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  emptySlotCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(7,16,11,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySlotText: { fontFamily: font.bodyMedium, fontSize: 10, color: 'rgba(246,245,238,0.42)', marginTop: 4, fontWeight: '600' },
  missingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    backgroundColor: 'rgba(7,16,11,0.55)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  missingText: { fontFamily: font.bodyMedium, fontSize: 12.5, color: colors.goldSoft, marginLeft: 5, fontWeight: '600' },
});
