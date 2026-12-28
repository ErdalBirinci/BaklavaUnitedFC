import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors, font, radius, spacing, type } from '@/lib/theme';
import type { Player, Position } from '@/lib/types';
import { POSITION_ORDER, positionLabel } from '@/lib/format';

const ROW_ORDER: Position[] = ['GK', 'DEF', 'MID', 'FWD'];

function PlayerChip({
  player,
  isCaptain,
  editable,
  onRemove,
  onCaptain,
  onOpen,
}: {
  player: Player;
  isCaptain: boolean;
  editable: boolean;
  onRemove: (id: string) => void;
  onCaptain: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const displayName = (player.short_name || player.full_name).split(/\s+/).slice(-1)[0] || player.full_name;
  return (
    <View style={[styles.chip, isCaptain && styles.chipCaptain]}>
      <View style={styles.chipTop}>
        <Text style={styles.jersey}>{player.jersey_number ?? '—'}</Text>
        {editable ? (
          <Pressable
            onPress={() => onCaptain(player.id)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={isCaptain ? `Kaptan: ${player.full_name}` : `Kaptan yap: ${player.full_name}`}
            style={[styles.captainButton, isCaptain && styles.captainButtonActive]}
          >
            <Text style={[styles.captainLetter, isCaptain && { color: colors.bgDeep }]}>K</Text>
          </Pressable>
        ) : isCaptain ? (
          <View style={[styles.captainButton, styles.captainButtonActive]}>
            <Text style={[styles.captainLetter, { color: colors.bgDeep }]}>K</Text>
          </View>
        ) : null}
      </View>
      <Pressable onPress={() => onOpen(player.id)} accessibilityRole="button" accessibilityLabel={`${player.full_name} profili`}>
        <Text style={styles.chipName} numberOfLines={1}>{displayName}</Text>
        <Text style={styles.chipPos} numberOfLines={1}>{positionLabel(player.position)}</Text>
      </Pressable>
      {isCaptain ? <Text style={styles.captainTag}>KAPTAN</Text> : null}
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

export function Pitch({
  players,
  captainId,
  editable,
  onRemove,
  onCaptain,
  onOpen,
}: {
  players: Player[];
  captainId: string | null;
  editable: boolean;
  onRemove: (id: string) => void;
  onCaptain: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const sorted = [...players].sort((a, b) => POSITION_ORDER[a.position] - POSITION_ORDER[b.position]);
  const rows = ROW_ORDER.map((position) => ({
    position,
    players: sorted.filter((player) => player.position === position),
  })).filter((row) => row.players.length > 0);
  const missing = Math.max(0, 7 - players.length);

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

      <View style={styles.rows}>
        {rows.length === 0 ? (
          <View style={styles.emptyPitch}>
            <View style={styles.emptyIcon}>
              <Ionicons name="shirt-outline" size={30} color={colors.gold} />
            </View>
            <Text style={styles.emptyTitle}>Saha boş</Text>
            <Text style={styles.emptyText}>Aşağıdaki havuzdan 7 futbolcu seçerek takımını kur.</Text>
          </View>
        ) : (
          rows.map((row) => (
            <View key={row.position} style={styles.row}>
              <View style={styles.rowLabelWrap}>
                <Text style={styles.rowLabel}>{positionLabel(row.position)}</Text>
              </View>
              <View style={styles.rowPlayers}>
                {row.players.map((player) => (
                  <PlayerChip
                    key={player.id}
                    player={player}
                    isCaptain={captainId === player.id}
                    editable={editable}
                    onRemove={onRemove}
                    onCaptain={onCaptain}
                    onOpen={onOpen}
                  />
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
    minHeight: 380,
    overflow: 'hidden',
  },
  rows: { flex: 1, justifyContent: 'space-around', gap: spacing.sm },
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
  rowLabel: { fontFamily: font.bodyMedium, fontSize: 8.5, letterSpacing: 1, color: 'rgba(246,245,238,0.72)', textTransform: 'uppercase' },
  rowPlayers: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 5, width: '100%' },
  chip: {
    width: 74,
    minHeight: 84,
    borderRadius: radius.md,
    backgroundColor: 'rgba(7,16,11,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.36)',
    paddingHorizontal: 4,
    paddingTop: 4,
    paddingBottom: 5,
    alignItems: 'center',
  },
  chipCaptain: { borderColor: colors.gold, backgroundColor: 'rgba(31,43,22,0.96)' },
  chipTop: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 },
  jersey: { fontFamily: font.displayBold, fontSize: 12, color: colors.goldSoft, minWidth: 22, textAlign: 'left', paddingLeft: 2 },
  captainButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captainButtonActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  captainLetter: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 12, color: colors.gold },
  chipName: { fontFamily: font.bodyMedium, fontWeight: '700', fontSize: 10.5, lineHeight: 14, color: colors.text, textAlign: 'center', marginTop: 1 },
  chipPos: { fontFamily: font.body, fontSize: 8.5, lineHeight: 12, color: 'rgba(246,245,238,0.65)', textAlign: 'center' },
  captainTag: { fontFamily: font.bodyMedium, fontWeight: '800', fontSize: 7.5, letterSpacing: 0.8, color: colors.gold, marginTop: 2 },
  removeButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 3, paddingVertical: 2, paddingHorizontal: 4, minHeight: 20 },
  removeText: { fontFamily: font.bodyMedium, fontSize: 9, color: colors.danger, marginLeft: 1, fontWeight: '600' },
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
  missingText: { fontFamily: font.bodyMedium, fontSize: 11.5, color: colors.goldSoft, marginLeft: 5, fontWeight: '600' },
});
