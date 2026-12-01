import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sampleCampusGeo, type PostLocation } from '../../core/src/modules/posts/campus-geo';
import { PostLocationPicker, PostLocationViewer } from './PostLocationFields';
import { GoogleMap } from './LocationMap';
import { SimulatedMap } from './SimulatedMap';
import type { GpsSource } from './location-effects';

const campus = sampleCampusGeo;
const point = { latitude: 21.037, longitude: 105.782 };
const gpsPoint = { latitude: 21.038, longitude: 105.781 };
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

function SlowTestMap() {
  return <Text style={styles.testMap}>Đang giả lập SDK chưa tải nền</Text>;
}

const modes = ['Chọn Found', 'Chọn Lost', 'Xem Found', 'Xem Lost', 'Xem bài cũ'] as const;
const sources = {
  'Bản đồ giả lập': SimulatedMap,
  'SDK Android': GoogleMap,
  'SDK chờ quá hạn': SlowTestMap,
};

export default function GeoDevScreen() {
  const [mode, setMode] = useState<(typeof modes)[number]>('Chọn Found');
  const [source, setSource] = useState<keyof typeof sources>('Bản đồ giả lập');
  const [gps, setGps] = useState<keyof typeof gpsDoubles>('Từ chối');
  const [confirmed, setConfirmed] = useState<PostLocation>();
  const surface = sources[source];
  const type = mode === 'Chọn Found' ? 'found' : mode === 'Chọn Lost' ? 'lost' : undefined;
  return <SafeAreaView style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>Thử GEO v1</Text>
      <Text>Khuôn viên và vị trí tổng hợp cho dev/test · {campus.version}</Text>
      <Text>{mode} · {source}</Text>
      <View key={mode + source}>
        {type && !confirmed
          ? <PostLocationPicker type={type} campus={campus} onConfirm={setConfirmed}
              surface={surface} gps={source === 'SDK Android' ? undefined : gpsDoubles[gps]} />
          : <PostLocationViewer campus={campus} surface={surface}
              location={confirmed ?? (mode === 'Xem Found' ? found : mode === 'Xem Lost' ? lost : null)} />}
      </View>
      {confirmed && <Button title="Chọn lại vị trí" onPress={() => setConfirmed(undefined)} />}
      <View style={styles.actions}>
        {modes.map(option => <Button key={option} title={option} onPress={() => {
          setMode(option);
          setConfirmed(undefined);
        }} />)}
      </View>
      <View style={styles.actions}>
        {(Object.keys(sources) as (keyof typeof sources)[]).map(option =>
          <Button key={option} title={option} onPress={() => setSource(option)} />)}
      </View>
      {source !== 'SDK Android' && <>
        <Text>GPS giả lập · {gps}</Text>
        <View style={styles.actions}>
          {Object.keys(gpsDoubles).map(option => <Button key={option} title={option}
            onPress={() => setGps(option as keyof typeof gpsDoubles)} />)}
        </View>
      </>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 24, gap: 12 },
  title: { fontSize: 23, fontWeight: '700', color: '#10192C' },
  testMap: { flex: 1, padding: 12, gap: 8, justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
