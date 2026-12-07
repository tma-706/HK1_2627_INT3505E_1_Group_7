import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, colors, Header, Screen } from '../../shared/MobileUI';
import { sampleCampusGeo, type SearchCircle } from '@lost-found/post-rules/geo';
import { PostLocationPicker } from '../../geo/PostLocationFields';
import type { FoundPostSearchQuery } from '@lost-found/public-feed';

export type DateRange = { start: string; end: string };
export type SearchFilters = { range?: DateRange; circle?: SearchCircle };
const campusZone = 'Asia/Ho_Chi_Minh';
const campusMonth = new Intl.DateTimeFormat('en', { timeZone: campusZone, year: 'numeric', month: 'numeric' });

function plusDay(day: string) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function dateQuery(range?: DateRange): Pick<FoundPostSearchQuery, 'from' | 'to'> {
  if (!range) return {};
  return { from: range.start + 'T00:00:00+07:00', to: plusDay(range.end) + 'T00:00:00+07:00' };
}

function monthStart(day?: string) {
  if (day) return new Date(day.slice(0, 7) + '-01T00:00:00Z');
  const parts = campusMonth.formatToParts(new Date());
  const year = Number(parts.find(part => part.type === 'year')?.value);
  const month = Number(parts.find(part => part.type === 'month')?.value);
  return new Date(Date.UTC(year, month - 1, 1));
}

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export default function SearchDateFilter({ filters, onCancel, onApply }: {
  filters: SearchFilters;
  onCancel: () => void;
  onApply: (filters: SearchFilters) => void;
}) {
  const { range } = filters;
  const [circle, setCircle] = useState(filters.circle);
  const [mapInteracting, setMapInteracting] = useState(false);
  const [start, setStart] = useState(range?.start);
  const [end, setEnd] = useState(range?.end);
  const [month, setMonth] = useState(() => monthStart(range?.start));
  const [missingEnd, setMissingEnd] = useState(false);
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const leading = (month.getUTCDay() + 6) % 7;

  function pick(day: string) {
    setMissingEnd(false);
    if (!start || end) {
      setStart(day);
      setEnd(undefined);
    } else if (day < start) {
      setStart(day);
      setEnd(start);
    } else {
      setEnd(day);
    }
  }

  function apply() {
    if (start && !end) {
      setMissingEnd(true);
      return;
    }
    onApply({ circle, range: start && end ? { start, end } : undefined });
  }

  return <Modal animationType="slide" onRequestClose={onCancel}>
    <Screen>
      <Header title="Bộ lọc" backLabel="Hủy chỉnh sửa bộ lọc" onBack={onCancel} />
      <ScrollView contentContainerStyle={styles.content} scrollEnabled={!mapInteracting}>
        <Text style={styles.heading}>Vị trí tìm kiếm</Text>
        <PostLocationPicker type="search" campus={sampleCampusGeo} circle={circle} onCircleChange={setCircle}
          onMapInteraction={setMapInteracting} />
        {circle && <Button title="Bỏ vùng tìm kiếm" tone="plain" onPress={() => setCircle(undefined)} />}
        <Text style={styles.heading}>Khoảng thời gian nhặt đồ</Text>
        <View style={styles.month}>
          <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" style={styles.action}
            onPress={() => setMonth(new Date(Date.UTC(year, monthIndex - 1, 1)))}>
            <Text style={styles.link}>‹</Text>
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={styles.monthLabel}>Tháng {monthIndex + 1}, {year}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" style={styles.action}
            onPress={() => setMonth(new Date(Date.UTC(year, monthIndex + 1, 1)))}>
            <Text style={styles.link}>›</Text>
          </Pressable>
        </View>
        <View style={styles.grid}>
          {weekdays.map(day => <Text key={day} style={[styles.cell, styles.weekday]}>{day}</Text>)}
          {Array.from({ length: leading }, (_, index) => <View key={index} style={styles.cell} />)}
          {Array.from({ length: days }, (_, index) => {
            const number = index + 1;
            const day = new Date(Date.UTC(year, monthIndex, number)).toISOString().slice(0, 10);
            const boundary = day === start || day === end;
            const inside = Boolean(start && end && start < day && day < end);
            return <Pressable key={day} style={[styles.cell, inside && styles.inside, boundary && styles.boundary]}
              accessibilityRole="button" accessibilityState={{ selected: boundary || inside }}
              accessibilityLabel={`Ngày ${number} tháng ${monthIndex + 1} năm ${year}`} onPress={() => pick(day)}>
              <Text style={[styles.day, boundary && styles.white]}>{number}</Text>
            </Pressable>;
          })}
        </View>
        {start && <Pressable style={styles.action} accessibilityRole="button" onPress={() => {
          setStart(undefined);
          setEnd(undefined);
          setMissingEnd(false);
        }}>
          <Text style={styles.link}>Bỏ ngày</Text>
        </Pressable>}
        {missingEnd && <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.error}>
          Hãy chọn ngày kết thúc hoặc bỏ khoảng ngày.
        </Text>}
      </ScrollView>
      <View style={styles.footer}>
        <Button title="Xem kết quả" tone="primary" onPress={apply} />
      </View>
    </Screen>
  </Modal>;
}

const styles = StyleSheet.create({
  heading: { color: colors.ink, fontSize: 19, fontWeight: '800' },
  content: { padding: 16, gap: 12 },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthLabel: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.28%', minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  weekday: { textAlign: 'center', textAlignVertical: 'center', lineHeight: 44, color: colors.muted, fontWeight: '700' },
  day: { color: colors.ink, fontSize: 16 },
  inside: { backgroundColor: colors.soft },
  boundary: { backgroundColor: colors.accent, borderRadius: 10 },
  error: { color: colors.error },
  action: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  link: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  white: { color: colors.surface },
  footer: { borderTopWidth: 1, borderColor: colors.border, padding: 18, backgroundColor: colors.surface },
});
