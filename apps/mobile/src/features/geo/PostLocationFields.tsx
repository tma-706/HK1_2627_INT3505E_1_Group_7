import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
  | { type: 'search'; circle?: SearchCircle | null; onCircleChange: (circle: SearchCircle) => void }
  | { type: 'lost'; circle?: SearchCircle | null; onCircleChange: (circle: SearchCircle) => void; onClear?: () => void }
);

export function PostLocationPicker(props: PickerProps) {
  const { campus, type, gps = androidGps, disabled } = props;
  const initialLocation = 'onConfirm' in props ? props.initialLocation : 'onCircleChange' in props ? props.circle : undefined;
  const [postPosition, setPostPosition] = useState(() =>
    type === 'found' && initialLocation?.kind === 'point' ? initialLocation.point
      : type === 'lost' && initialLocation?.kind === 'circle' ? initialLocation.center : undefined);
  const maxLostRadius = Math.min(searchRadius.max, campus.maxLostRadiusM);
  const [localRadius, setRadius] = useState(() =>
    initialLocation?.kind === 'circle' ? initialLocation.radiusM
      : type === 'search' ? 25 : maxLostRadius);
  const radiusM = type === 'lost' && 'onCircleChange' in props
    ? props.circle?.radiusM ?? maxLostRadius
    : localRadius;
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
    if (disabled) return;
    if (type !== 'lost' || !('onCircleChange' in props)) setRadius(radius);
    if ('onCircleChange' in props && position) {
      const circle = type === 'search' ? validateSearchCircle(position, radius, campus)
        : validatePostLocation('lost', { kind: 'circle', center: position, radiusM: radius }, campus)?.location;
      if (circle?.kind === 'circle') props.onCircleChange(circle);
    }
  }

  const lost = type === 'lost';
  const onClear = 'onClear' in props ? props.onClear : undefined;
  return (
    <View style={[styles.fields, lost && styles.locationCard]}>
      {lost ? <View style={styles.locationHeader}>
        <View style={styles.locationCopy}>
          <Text accessibilityRole="header" style={styles.heading}>Khu vực mất</Text>
          <Text style={styles.hint} accessibilityLiveRegion="polite">{confirmed
            ? 'Chạm điểm khác để đổi tâm khu vực.'
            : 'Chạm một điểm trên bản đồ để chọn tâm khu vực.'}</Text>
        </View>
        {confirmed && onClear && <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
          disabled={disabled} onPress={() => { setPickError(false); onClear(); }}
          style={({ pressed }) => [styles.clear, (pressed || disabled) && styles.dimmed]}>
          <Text style={styles.clearLabel}>Bỏ vị trí</Text>
        </Pressable>}
      </View> : <Text style={styles.label}>{type === 'found'
        ? 'Chạm bản đồ để đặt ghim' : 'Chạm bản đồ để đặt tâm vùng tìm kiếm'}</Text>}
      <LocationMap campus={campus} location={mapLocation} onPick={pick} cameraRef={attachCamera}
        onMapInteraction={props.onMapInteraction}
        onRetry={() => setGpsNotice('')} />
      {type === 'search' && <Button title={locating ? 'Đang lấy vị trí GPS' : 'Đưa bản đồ đến vị trí GPS'}
        onPress={() => void moveToGps()} disabled={disabled || locating || !hasCamera} />}
      {type === 'search' && !!gpsNotice && <Text accessibilityRole="alert" style={styles.notice}>{gpsNotice}</Text>}
      {pickError && <Text accessibilityRole="alert" style={styles.error}>Hãy chọn điểm trong khuôn viên.</Text>}
      {lost && confirmed && <RadiusSlider value={radiusM} min={searchRadius.min} max={maxLostRadius}
        label="Chọn kích thước" hint="Bán kính tính từ tâm khu vực" disabled={disabled} onChange={changeRadius} />}
      {type === 'search' && <RadiusSlider value={radiusM} {...searchRadius}
        label="Bán kính tìm kiếm" onChange={changeRadius} />}
      {confirmed && 'onConfirm' in props && <LocationSummary location={confirmed} />}
      {'onConfirm' in props && <Button tone="primary" title="Xác nhận vị trí" disabled={disabled || !confirmed}
        onPress={() => { if (confirmed) props.onConfirm(confirmed); }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 12 },
  locationCard: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 12 },
  locationHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  locationCopy: { flex: 1, gap: 3 },
  heading: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  clear: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  clearLabel: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  dimmed: { opacity: 0.55 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink },
  summary: { padding: 12, gap: 4, backgroundColor: colors.soft, borderRadius: 12 },
  notice: { color: colors.ink },
  error: { color: colors.error },
});
