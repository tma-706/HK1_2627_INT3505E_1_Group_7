import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { colors } from '../../shared/ui/MobileUI';

const thumb = 24;
const step = 1;

export default function RadiusSlider({ value, min = 1, max, label = 'Bán kính vùng thất lạc', hint, disabled, onChange }: {
  value: number; min?: number; max: number; label?: string; hint?: string; disabled?: boolean; onChange: (value: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const frame = useRef<number | null>(null);
  const pendingValue = useRef(value);
  const emittedValue = useRef(value);
  useEffect(() => { emittedValue.current = value; }, [value]);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);
  const travel = Math.max(0, width - thumb);
  const offset = travel * (max > min ? (value - min) / (max - min) : 0);

  function flush() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (pendingValue.current === emittedValue.current) return;
    emittedValue.current = pendingValue.current;
    onChange(pendingValue.current);
  }

  function setFromTouch(event: GestureResponderEvent, final = false) {
    if (travel === 0) return;
    const fraction = (event.nativeEvent.locationX - thumb / 2) / travel;
    const next = Math.round((min + fraction * (max - min)) / step) * step;
    pendingValue.current = Math.min(max, Math.max(min, next));
    if (final) flush();
    else if (frame.current === null && pendingValue.current !== emittedValue.current) {
      frame.current = requestAnimationFrame(flush);
    }
  }

  return <View style={[styles.control, hint && styles.inset]}>
    <View style={styles.labelRow}>
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        {!!hint && <Text style={styles.hint}>{hint}</Text>}
      </View>
      <Text style={styles.value}>{value} m</Text>
    </View>
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled }}
      accessibilityValue={{ min, max, now: Math.round(value), text: `${value} mét` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        if (disabled) return;
        const delta = nativeEvent.actionName === 'increment' ? step : -step;
        onChange(Math.min(max, Math.max(min, value + delta)));
      }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !disabled}
      onResponderGrant={event => setFromTouch(event, true)}
      onResponderMove={event => setFromTouch(event)}
      onResponderRelease={event => setFromTouch(event, true)}
      onResponderTerminationRequest={() => false}
      style={[styles.touch, disabled && styles.dimmed]}>
      <View pointerEvents="none" style={styles.track}>
        <View style={[styles.fill, { width: offset }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: offset }]} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  control: { backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 12, paddingTop: 10 },
  inset: { backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  copy: { flex: 1, gap: 2 },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  hint: { color: colors.muted, fontSize: 12 },
  value: { color: colors.accent, fontWeight: '800', fontVariant: ['tabular-nums'], backgroundColor: colors.soft,
    borderRadius: 7, paddingHorizontal: 8, paddingVertical: 5 },
  touch: { height: 48, justifyContent: 'center' },
  dimmed: { opacity: 0.55 },
  track: { marginHorizontal: thumb / 2, height: 6, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden' },
  fill: { backgroundColor: colors.accent, height: '100%' },
  thumb: { position: 'absolute', width: thumb, height: thumb, borderRadius: thumb / 2,
    backgroundColor: colors.accent, borderColor: colors.surface, borderWidth: 2 },
});
