import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import {
  isInCampus, searchRadius, validatePostLocation, validateSearchCircle, type CampusGeo, type Coordinates, type GeoPostType, type PostLocation, type SearchCircle,
} from '@lost-found/post-rules/geo';
import { LocationMap, type CameraHandle } from './LocationMap';
import { findCameraTarget, type GpsSource } from './location-effects';
import RadiusSlider from './RadiusSlider';
import { androidGps } from './native-gps';

const gpsMessages = {
  denied: 'Chưa cấp quyền vị trí. Bạn có thể chọn trên bản đồ.',
  timeout: 'Hết thời gian chờ GPS. Bạn có thể chọn trên bản đồ.',
  outside: 'GPS ở ngoài khuôn viên. Bạn có thể chọn trên bản đồ.',
  failed: 'Không lấy được vị trí GPS. Bạn có thể chọn trên bản đồ.',
};

function LocationSummary({ location }: { location: PostLocation }) {
  const { latitude, longitude } = location.kind === 'point' ? location.point : location.center;
  return <View style={styles.summary}>
    <Text style={styles.label}>{location.kind === 'point' ? 'Điểm tìm thấy' : 'Tâm vùng thất lạc'}</Text>
    <Text>Vĩ độ {latitude.toFixed(6)} · Kinh độ {longitude.toFixed(6)}</Text>
    {location.kind === 'circle' && <Text>Bán kính {location.radiusM} m</Text>}
  </View>;
}

export function PostLocationViewer({ campus, location }: { campus: CampusGeo; location: PostLocation | null }) {
  if (!location) return <Text>Bài này chưa có vị trí đã xác nhận</Text>;
  return <View style={styles.fields}>
    <LocationSummary location={location} />
    <LocationMap campus={campus} location={location} />
  </View>;
}

type PickerProps = { campus: CampusGeo; gps?: GpsSource; disabled?: boolean; onMapInteraction?: (active: boolean) => void } & (
  | { type: GeoPostType; initialLocation?: PostLocation | null; onConfirm: (location: PostLocation) => void }
  | { type: 'found'; point?: Coordinates; onPointChange: (point: Coordinates) => void }
  | { type: 'search' | 'lost'; circle?: SearchCircle | null; onCircleChange: (circle: SearchCircle) => void }
);

export function PostLocationPicker(props: PickerProps) {
  const { campus, type, gps = androidGps, disabled } = props;
  const initialLocation = 'onConfirm' in props ? props.initialLocation : 'onCircleChange' in props ? props.circle : undefined;
  const [postPosition, setPostPosition] = useState(() =>
    type === 'found' && initialLocation?.kind === 'point' ? initialLocation.point
      : type === 'lost' && initialLocation?.kind === 'circle' ? initialLocation.center : undefined);
  const maxLostRadius = Math.min(searchRadius.max, campus.maxLostRadiusM);
  const [radiusM, setRadius] = useState(() =>
    initialLocation?.kind === 'circle' ? initialLocation.radiusM
      : type === 'search' ? 25 : maxLostRadius);
  const position = 'onPointChange' in props ? props.point : 'onCircleChange' in props ? props.circle?.center : postPosition;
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

  const candidate = position && (type === 'found'
    ? { kind: 'point', point: position }
    : { kind: 'circle', center: position, radiusM });
  const confirmed = type === 'search'
    ? ('onCircleChange' in props ? props.circle : undefined)
    : validatePostLocation(type, candidate, campus)?.location;
  const mapLocation: PostLocation | null = confirmed ?? (position ? { kind: 'point', point: position } : null);

  async function moveToGps() {
    if (disabled || gpsRequest.current || !camera.current) return;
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
    if (disabled) return;
    const valid = isInCampus(point, campus);
    setPickError(!valid);
    if (!valid) return;
    if ('onCircleChange' in props) {
      const circle = type === 'search' ? validateSearchCircle(point, radiusM, campus)
        : validatePostLocation('lost', { kind: 'circle', center: point, radiusM }, campus)?.location;
      if (circle?.kind === 'circle') props.onCircleChange(circle);
    } else if ('onPointChange' in props) props.onPointChange(point);
    else setPostPosition(point);
  }

  function changeRadius(radius: number) {
    setRadius(radius);
    if ('onCircleChange' in props && position) {
      const circle = type === 'search' ? validateSearchCircle(position, radius, campus)
        : validatePostLocation('lost', { kind: 'circle', center: position, radiusM: radius }, campus)?.location;
      if (circle?.kind === 'circle') props.onCircleChange(circle);
    }
  }

  return (
    <View style={styles.fields}>
      <Text style={styles.label}>{type === 'found' ? 'Chạm bản đồ để đặt ghim'
        : type === 'search' ? 'Chạm bản đồ để đặt tâm vùng tìm kiếm' : 'Chạm bản đồ để đặt tâm vùng thất lạc'}</Text>
      <LocationMap campus={campus} location={mapLocation} onPick={pick} cameraRef={attachCamera}
        onMapInteraction={props.onMapInteraction}
        onRetry={() => setGpsNotice('')} />
      {type === 'search' && <Button title={locating ? 'Đang lấy vị trí GPS' : 'Đưa bản đồ đến vị trí GPS'}
        onPress={() => void moveToGps()} disabled={disabled || locating || !hasCamera} />}
      {type === 'search' && !!gpsNotice && <Text accessibilityRole="alert" style={styles.notice}>{gpsNotice}</Text>}
      {pickError && <Text accessibilityRole="alert" style={styles.error}>Hãy chọn điểm trong khuôn viên.</Text>}
      {type === 'lost' && <RadiusSlider value={radiusM} min={searchRadius.min} max={maxLostRadius} onChange={changeRadius} />}
      {type === 'search' && <RadiusSlider value={radiusM} {...searchRadius}
        label="Bán kính tìm kiếm" onChange={changeRadius} />}
      {confirmed && 'onConfirm' in props && <LocationSummary location={confirmed} />}
      {'onConfirm' in props && <Button tone="primary" title="Xác nhận vị trí" disabled={!confirmed}
        onPress={() => { if (confirmed) props.onConfirm(confirmed); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 12 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink },
  summary: { padding: 12, gap: 4, backgroundColor: colors.soft, borderRadius: 12 },
  notice: { color: colors.ink },
  error: { color: colors.error },
});
