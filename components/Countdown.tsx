import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { countdownParts } from '@/lib/format';
import { colors, font, radius, spacing, type } from '@/lib/theme';

export function Countdown({
  deadline,
  serverTimeIso,
  onExpire,
  style,
}: {
  deadline: string | null | undefined;
  serverTimeIso?: string | null;
  onExpire?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const offsetRef = useRef(0);
  if (serverTimeIso) {
    const parsed = new Date(serverTimeIso).getTime();
    if (Number.isFinite(parsed)) {
      offsetRef.current = parsed - Date.now();
    }
  }
  const [now, setNow] = useState(() => Date.now() + offsetRef.current);
  const expiredReported = useRef(false);

  useEffect(() => {
    expiredReported.current = false;
  }, [deadline]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() + offsetRef.current), 1000);
    return () => clearInterval(timer);
  }, []);

  const parts = countdownParts(deadline, now);

  useEffect(() => {
    if (parts.expired && !expiredReported.current) {
      expiredReported.current = true;
      onExpire?.();
    }
  }, [parts.expired, onExpire]);

  if (parts.expired) {
    return (
      <View style={[styles.expired, style]}>
        <Text style={styles.expiredText}>Kadro kilidi kapandı</Text>
      </View>
    );
  }

  const boxes: Array<{ label: string; value: string }> = [
    ...(parts.days > 0 ? [{ label: 'Gün', value: String(parts.days) }] : []),
    { label: 'Saat', value: String(parts.hours).padStart(2, '0') },
    { label: 'Dakika', value: String(parts.minutes).padStart(2, '0') },
    { label: 'Saniye', value: String(parts.seconds).padStart(2, '0') },
  ];

  return (
    <View style={[styles.row, style]} accessibilityLabel={`Kadro kilidine kalan süre: ${parts.text}`}>
      {boxes.map((box, index) => (
        <React.Fragment key={box.label}>
          <View style={styles.box}>
            <Text style={styles.value}>{box.value}</Text>
            <Text style={styles.label}>{box.label}</Text>
          </View>
          {index < boxes.length - 1 ? <Text style={styles.colon}>:</Text> : null}
        </React.Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  box: {
    minWidth: 54,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(7,16,11,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(216,180,90,0.26)',
    alignItems: 'center',
  },
  value: { fontFamily: font.displayBold, fontSize: 21, lineHeight: 25, color: colors.gold },
  label: { fontFamily: font.bodyMedium, fontSize: 9, letterSpacing: 0.7, color: colors.muted, textTransform: 'uppercase', marginTop: 1 },
  colon: { color: colors.gold, fontFamily: font.displayBold, fontSize: 20, marginHorizontal: 3, marginTop: -10 },
  expired: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: 'rgba(255,111,111,0.35)',
  },
  expiredText: { ...type.small, color: colors.danger, fontFamily: font.bodyMedium, fontWeight: '700' },
});
