import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../shared/MobileUI';
import { DateTimeFields } from './DateTimeFields';
import { selectedDateTime, type TimeRange } from './post-date-time';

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

const styles = StyleSheet.create({
  section: { gap: 9 },
  heading: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  error: { color: colors.error },
});
