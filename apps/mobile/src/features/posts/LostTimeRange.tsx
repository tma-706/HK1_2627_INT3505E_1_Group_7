import { useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/ui/MobileUI';

const dayLabel = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const twoDigits = (value: number) => String(value).padStart(2, '0');
const timeLabel = (date: Date) => twoDigits(date.getHours()) + ':' + twoDigits(date.getMinutes());

export const lostTimeLabel = (date: Date) => dayLabel.format(date) + ' ' + timeLabel(date);
export type DateTimeValue = { day?: Date; time?: Date };
export type TimeRange = { from: DateTimeValue; to: DateTimeValue };
export const dateTimeValue = (date: Date): DateTimeValue => ({ day: date, time: date });
export function selectedDateTime(value: DateTimeValue): Date | undefined {
  if (!value.day || !value.time) return undefined;
  const result = new Date(value.day);
  result.setHours(value.time.getHours(), value.time.getMinutes(), 0, 0);
  return result;
}


export default function LostTimeRange({ range, onChange, disabled }: {
  range: TimeRange; onChange: (value: TimeRange) => void; disabled: boolean;
}) {
  const from = selectedDateTime(range.from);
  const to = selectedDateTime(range.to);
  return <View style={styles.section}>
    <Text style={styles.heading}>Khoảng thời gian mất</Text>
    {(['from', 'to'] as const).map(edge => {
      const label = edge === 'from' ? 'Từ' : 'Đến';
      return <DateTimeFields key={edge} label={label} value={range[edge]}
        onChange={value => onChange({ ...range, [edge]: value })} disabled={disabled} />;
    })}
    {from && to && to < from && <Text accessibilityRole="alert" style={styles.error}>
      Mốc kết thúc phải từ mốc bắt đầu trở đi.
    </Text>}
  </View>;
}

export function DateTimeFields({ value, onChange, disabled, label, showLabel = true }: {
  value: DateTimeValue; onChange: (value: DateTimeValue) => void; disabled: boolean; label: string; showLabel?: boolean;
}) {
  const [selection, setSelection] = useState<'day' | 'time'>();
  const close = () => setSelection(undefined);

  function select(date: Date) {
    if (selection === 'day') onChange({ ...value, day: date });
    else onChange({ ...value, time: date });
    close();
  }

  return <View style={styles.row}>
    {showLabel && <Text style={styles.edge}>{label}</Text>}
    <View style={styles.dateField}>
      <Button title={value.day ? dayLabel.format(value.day) : 'Chọn ngày'} accessibilityLabel={`Ngày · ${label} · ${value.day ? dayLabel.format(value.day) : 'Chưa chọn'}`}
        onPress={() => setSelection('day')} disabled={disabled} />
    </View>
    <View style={styles.timeField}>
      <Button title={value.time ? timeLabel(value.time) : 'Chọn giờ'} accessibilityLabel={`Giờ · ${label} · ${value.time ? timeLabel(value.time) : 'Chưa chọn'}`}
        onPress={() => setSelection('time')} disabled={disabled} />
    </View>
    {selection && <Modal animationType="slide" onRequestClose={close}>
      <Screen>
        <Header title={selection === 'day' ? 'Chọn ngày' : 'Chọn giờ'} onBack={close} />
        {selection === 'day' ? <Calendar value={value.day ?? new Date()} onPick={select} /> : <Clock value={value.time ?? new Date()} onPick={select} />}
      </Screen>
    </Modal>}
  </View>;
}

function Calendar({ value, onPick }: { value: Date; onPick: (date: Date) => void }) {
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const year = month.getFullYear();
  const index = month.getMonth();
  const days = new Date(year, index + 1, 0).getDate();
  const leading = (month.getDay() + 6) % 7;

  return <View style={styles.body}>
    <View style={styles.month}>
      <Button title="‹" accessibilityLabel="Tháng trước" tone="plain" onPress={() => setMonth(new Date(year, index - 1, 1))} />
      <Text style={styles.heading}>Tháng {index + 1}, {year}</Text>
      <Button title="›" accessibilityLabel="Tháng sau" tone="plain" onPress={() => setMonth(new Date(year, index + 1, 1))} />
    </View>
    <View style={styles.grid}>
      {weekdays.map(day => <View key={day} style={styles.cell}><Text style={styles.muted}>{day}</Text></View>)}
      {Array.from({ length: leading }, (_, i) => <View key={`blank-${i}`} style={styles.cell} />)}
      {Array.from({ length: days }, (_, i) => {
        const day = i + 1;
        const selected = value.getFullYear() === year && value.getMonth() === index && value.getDate() === day;
        return <Pressable key={day} style={[styles.cell, selected && styles.selected]} accessibilityRole="button"
          accessibilityLabel={`Ngày ${day} tháng ${index + 1} năm ${year}`} accessibilityState={{ selected }}
          onPress={() => onPick(new Date(year, index, day, value.getHours(), value.getMinutes()))}>
          <Text style={selected ? styles.selectedText : styles.number}>{day}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

function Clock({ value, onPick }: { value: Date; onPick: (date: Date) => void }) {
  const [hour, setHour] = useState(value.getHours());
  const [minute, setMinute] = useState(value.getMinutes());

  return <View style={styles.body}>
    <View style={styles.wheels}>
      <Wheel label="Giờ" value={hour} count={24} onChange={setHour} />
      <Wheel label="Phút" value={minute} count={60} onChange={setMinute} />
    </View>
    <Button title="Xong" tone="primary" onPress={() => {
      const date = new Date(value);
      date.setHours(hour, minute, 0, 0);
      onPick(date);
    }} />
  </View>;
}

const itemHeight = 48;
function Wheel({ label, value, count, onChange }: {
  label: string; value: number; count: number; onChange: (value: number) => void;
}) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const positioned = useRef(false);

  return <View style={styles.wheelColumn}>
    <Text style={styles.heading}>{label}</Text>
    <ScrollView ref={ref} style={styles.wheel} contentContainerStyle={styles.wheelContent}
      showsVerticalScrollIndicator={false} snapToInterval={itemHeight} decelerationRate="fast"
      onContentSizeChange={() => {
        if (positioned.current) return;
        positioned.current = true;
        ref.current?.scrollTo({ y: value * itemHeight, animated: false });
      }}
      onScroll={({ nativeEvent }) => {
        const next = Math.max(0, Math.min(count - 1, Math.round(nativeEvent.contentOffset.y / itemHeight)));
        if (next !== value) onChange(next);
      }} scrollEventThrottle={32}>
      {Array.from({ length: count }, (_, n) => <Pressable key={n} accessibilityRole="button"
        accessibilityLabel={`${twoDigits(n)} ${label.toLowerCase()}`} accessibilityState={{ selected: n === value }}
        style={[styles.wheelItem, n === value && styles.selected]}
        onPress={() => { onChange(n); ref.current?.scrollTo({ y: n * itemHeight, animated: true }); }}>
        <Text style={n === value ? styles.selectedText : styles.number}>{twoDigits(n)}</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 9 },
  heading: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  edge: { width: 36, color: colors.ink, fontWeight: '700' },
  dateField: { flex: 1.35 },
  timeField: { flex: 1 },
  body: { padding: 18, gap: 18 },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.28%', minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  muted: { color: colors.muted },
  number: { fontSize: 16, color: colors.ink, fontVariant: ['tabular-nums'] },
  selected: { borderRadius: 12, backgroundColor: colors.accent },
  selectedText: { color: colors.surface, fontWeight: '700', fontSize: 16 },
  error: { color: colors.error },
  wheels: { flexDirection: 'row', gap: 14 },
  wheelColumn: { flex: 1, gap: 8 },
  wheel: { height: itemHeight * 3, backgroundColor: colors.surface, borderRadius: 15 },
  wheelContent: { paddingVertical: itemHeight, paddingHorizontal: 8 },
  wheelItem: { height: itemHeight, alignItems: 'center', justifyContent: 'center' },
});
