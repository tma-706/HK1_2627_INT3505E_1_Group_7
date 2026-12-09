import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { colors } from '../../shared/ui/MobileUI';

const thumb = 24;
const step = 1;

export default function RadiusSlider({ value, min = 1, max, label = 'Bán kính vùng thất lạc', onChange }: {
  value: number; min?: number; max: number; label?: string; onChange: (value: number) => void;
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

  return <View style={styles.control}>
    <View style={styles.labelRow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value} m</Text>
    </View>
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ min, max, now: Math.round(value), text: `${value} mét` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        const delta = nativeEvent.actionName === 'increment' ? step : -step;
        onChange(Math.min(max, Math.max(min, value + delta)));
      }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={event => setFromTouch(event, true)}
      onResponderMove={event => setFromTouch(event)}
      onResponderRelease={event => setFromTouch(event, true)}
      onResponderTerminationRequest={() => false}
      style={styles.touch}>
      <View pointerEvents="none" style={styles.track}>
        <View style={[styles.fill, { width: offset }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: offset }]} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  control: { backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 12, paddingTop: 10 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  value: { color: colors.accent, fontWeight: '800', fontVariant: ['tabular-nums'] },
  touch: { height: 48, justifyContent: 'center' },
  track: { marginHorizontal: thumb / 2, height: 8, backgroundColor: colors.soft, borderRadius: 4, overflow: 'hidden' },
  fill: { backgroundColor: colors.accent, height: '100%' },
  thumb: { position: 'absolute', width: thumb, height: thumb, borderRadius: thumb / 2,
    backgroundColor: colors.accent, borderColor: colors.surface, borderWidth: 2 },
});
