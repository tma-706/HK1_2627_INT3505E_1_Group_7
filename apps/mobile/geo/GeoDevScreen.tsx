import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sampleCampusGeo, type PostLocation, type SearchCircle } from '@lost-found/post-rules/geo';
import { PostLocationPicker, PostLocationViewer } from './PostLocationFields';
import type { GpsSource } from './location-effects';

const campus = sampleCampusGeo;
const point = { latitude: 21.037, longitude: 105.782 };
const gpsPoint = { latitude: 21.04015, longitude: 105.7823 };
const lost: PostLocation = { kind: 'circle', center: point, radiusM: 60 };
const found: PostLocation = { kind: 'point', point };
const gpsDoubles = {
  'Trong campus': { requestPermission: async () => true, locate: async () => gpsPoint },
  'Từ chối': { requestPermission: async () => false, locate: async () => point },
  'Ngoài campus': { requestPermission: async () => true, locate: async () => ({ latitude: 0, longitude: 0 }) },
  'Hết thời gian': {
    requestPermission: async () => true,
    locate: signal => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('GPS cancelled')), { once: true });
    }),
  },
  'Lỗi GPS': { requestPermission: async () => true, locate: async () => { throw new Error('GPS unavailable'); } },
} satisfies Record<string, GpsSource>;

const modes = ['Chọn Found', 'Chọn Lost', 'Lọc Found', 'Xem Found', 'Xem Lost', 'Xem bài cũ'] as const;

export default function GeoDevScreen() {
  const [mode, setMode] = useState<(typeof modes)[number]>('Chọn Found');
  const [gps, setGps] = useState<keyof typeof gpsDoubles | 'Thiết bị'>('Thiết bị');
  const [confirmed, setConfirmed] = useState<PostLocation>();
  const [circle, setCircle] = useState<SearchCircle>();
  const type = mode === 'Chọn Found' ? 'found' : mode === 'Chọn Lost' ? 'lost' : undefined;
  return <SafeAreaView style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>Thử GEO v1</Text>
      <Text>Ranh giới tham khảo và vị trí mẫu · {campus.version}</Text>
      <Text>{mode}</Text>
      <View key={mode}>
        {mode === 'Lọc Found'
          ? <PostLocationPicker type="search" campus={campus} circle={circle} onCircleChange={setCircle}
              gps={gps === 'Thiết bị' ? undefined : gpsDoubles[gps]} />
          : type && !confirmed
            ? <PostLocationPicker type={type} campus={campus} onConfirm={setConfirmed} />
            : <PostLocationViewer campus={campus}
                location={confirmed ?? (mode === 'Xem Found' ? found : mode === 'Xem Lost' ? lost : null)} />}
      </View>
      {confirmed && <Button title="Chọn lại vị trí" onPress={() => setConfirmed(undefined)} />}
      <View style={styles.actions}>
        {modes.map(option => <Button key={option} title={option} onPress={() => {
          setMode(option);
          setConfirmed(undefined);
          setCircle(undefined);
        }} />)}
      </View>
      {mode === 'Lọc Found' && <>
        <Text>Nguồn GPS · {gps}</Text>
        <View style={styles.actions}>
          {(['Thiết bị', ...Object.keys(gpsDoubles)] as (typeof gps)[]).map(option => <Button key={option}
            title={option} onPress={() => setGps(option)} />)}
        </View>
      </>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 24, gap: 12 },
  title: { fontSize: 23, fontWeight: '700', color: '#10192C' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
