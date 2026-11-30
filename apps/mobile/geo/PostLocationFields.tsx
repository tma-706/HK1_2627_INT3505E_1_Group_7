import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  isInCampus, validatePostLocation, type CampusGeo, type Coordinates, type GeoPostType, type PostLocation,
} from '../../core/src/modules/posts/campus-geo';
import { LocationMap, type CameraHandle, type MapSurface } from './LocationMap';
import { findCameraTarget, type GpsSource } from './location-effects';
import { androidGps } from './native-gps';

const gpsMessages = {
  denied: 'Chưa cấp quyền vị trí. Bạn có thể chọn trên bản đồ.',
  timeout: 'Hết thời gian chờ GPS. Bạn có thể chọn trên bản đồ.',
  outside: 'GPS ở ngoài khuôn viên. Bạn có thể chọn trên bản đồ.',
  failed: 'Không lấy được vị trí GPS. Bạn có thể chọn trên bản đồ.',
};

type MapProps = { campus: CampusGeo; surface?: MapSurface };

function LocationSummary({ location }: { location: PostLocation }) {
  const { latitude, longitude } = location.kind === 'point' ? location.point : location.center;
  return <View style={styles.summary}>
    <Text style={styles.label}>{location.kind === 'point' ? 'Điểm tìm thấy' : 'Tâm vùng thất lạc'}</Text>
    <Text>Vĩ độ {latitude.toFixed(6)} · Kinh độ {longitude.toFixed(6)}</Text>
    {location.kind === 'circle' && <Text>Bán kính {location.radiusM} m</Text>}
  </View>;
}

export function PostLocationViewer({ campus, surface, location }: MapProps & { location: PostLocation | null }) {
  if (!location) return <Text>Bài này chưa có vị trí đã xác nhận</Text>;
  return <View style={styles.fields}>
    <LocationSummary location={location} />
    <LocationMap campus={campus} location={location} surface={surface} />
  </View>;
}

export function PostLocationPicker({ campus, type, initialLocation, onConfirm, gps = androidGps, surface }:
  MapProps & {
    type: GeoPostType;
    initialLocation?: PostLocation | null;
    onConfirm: (location: PostLocation) => void;
    gps?: GpsSource;
  }) {
  const [position, setPosition] = useState(() =>
    type === 'found' && initialLocation?.kind === 'point' ? initialLocation.point
      : type === 'lost' && initialLocation?.kind === 'circle' ? initialLocation.center : undefined);
  const [radius, setRadius] = useState(() => String(
    type === 'lost' && initialLocation?.kind === 'circle' ? initialLocation.radiusM : Math.min(50, campus.maxLostRadiusM),
  ));
  const [pickError, setPickError] = useState(false);
  const [gpsNotice, setGpsNotice] = useState('');
  const [locating, setLocating] = useState(false);
  const [hasCamera, setHasCamera] = useState(false);
  const gpsRequest = useRef<AbortController>(null);
  const camera = useRef<CameraHandle>(null);
  const attachCamera = useCallback((handle: CameraHandle | null) => {
    camera.current = handle;
    setHasCamera(handle !== null);
    if (!handle) {
      gpsRequest.current?.abort();
      gpsRequest.current = null;
      setLocating(false);
    }
  }, []);
  useEffect(() => () => gpsRequest.current?.abort(), []);

  const radiusM = /^\d+(?:[.,]\d+)?(?:e[+-]?\d+)?$/i.test(radius.trim())
    ? Number(radius.trim().replace(',', '.')) : NaN;
  const radiusValid = radiusM > 0 && radiusM <= campus.maxLostRadiusM;
  const candidate = position && (type === 'found'
    ? { kind: 'point', point: position }
    : { kind: 'circle', center: position, radiusM });
  const confirmed = validatePostLocation(type, candidate, campus)?.location;
  const mapLocation: PostLocation | null = confirmed ?? (position ? { kind: 'point', point: position } : null);

  async function moveToGps() {
    if (gpsRequest.current || !camera.current) return;
    const request = new AbortController();
    gpsRequest.current = request;
    setGpsNotice('');
    setLocating(true);
    const result = await findCameraTarget(gps, point => isInCampus(point, campus), request.signal);
    if (request.signal.aborted) return;
    gpsRequest.current = null;
    setLocating(false);
    if (result.kind === 'target') camera.current?.moveTo(result.point);
    else if (result.kind !== 'cancelled') setGpsNotice(gpsMessages[result.kind]);
  }

  function pick(point: Coordinates) {
    const valid = isInCampus(point, campus);
    setPickError(!valid);
    if (valid) setPosition(point);
  }

  return (
    <View style={styles.fields}>
      <Text style={styles.label}>{type === 'found' ? 'Chạm bản đồ để đặt ghim' : 'Chạm bản đồ để đặt tâm vùng thất lạc'}</Text>
      <LocationMap campus={campus} location={mapLocation} onPick={pick} cameraRef={attachCamera}
        surface={surface} onRetry={() => setGpsNotice('')} />
      <Button title={locating ? 'Đang lấy vị trí GPS' : 'Đưa bản đồ đến vị trí GPS'}
        onPress={() => void moveToGps()} disabled={locating || !hasCamera} />
      {!!gpsNotice && <Text accessibilityRole="alert" style={styles.notice}>{gpsNotice}</Text>}
      {pickError && <Text accessibilityRole="alert" style={styles.error}>Hãy chọn điểm trong khuôn viên.</Text>}
      {type === 'lost' && <>
        <Text style={styles.label}>Bán kính vùng thất lạc (m)</Text>
        <TextInput accessibilityLabel="Bán kính vùng thất lạc theo mét" style={styles.input}
          keyboardType="decimal-pad" value={radius} onChangeText={setRadius} />
        {!radiusValid && <Text accessibilityRole="alert" style={styles.error}>
          Bán kính phải lớn hơn 0 và tối đa {campus.maxLostRadiusM} m.
        </Text>}
      </>}
      {confirmed && <LocationSummary location={confirmed} />}
      <Button title="Xác nhận vị trí" disabled={!confirmed}
        onPress={() => { if (confirmed) onConfirm(confirmed); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 12 },
  label: { fontSize: 15, fontWeight: '600', color: '#10192C' },
  summary: { padding: 12, gap: 4, backgroundColor: '#EEF5FF', borderRadius: 12 },
  notice: { color: '#294782' },
  error: { color: '#A72735' },
  input: { minHeight: 48, borderColor: '#D8E3F2', borderWidth: 1, borderRadius: 11, paddingHorizontal: 12 },
});
