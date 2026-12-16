import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import {
  isInCampus, searchRadius, validatePostLocation, validateSearchCircle, type CampusGeo, type Coordinates, type GeoPostType, type PostLocation, type SearchCircle,
} from '@lost-found/post-rules/geo';
import { LocationMap } from './LocationMap';
import RadiusSlider from './RadiusSlider';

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

type PickerProps = { campus: CampusGeo; disabled?: boolean; onMapInteraction?: (active: boolean) => void } & (
  | { type: GeoPostType; initialLocation?: PostLocation | null; onConfirm: (location: PostLocation) => void }
  | { type: 'found'; point?: Coordinates; onPointChange: (point: Coordinates) => void }
  | { type: 'search'; circle?: SearchCircle | null; onCircleChange: (circle: SearchCircle) => void }
  | { type: 'lost'; circle?: SearchCircle | null; onCircleChange: (circle: SearchCircle) => void; onClear?: () => void }
);

export function PostLocationPicker(props: PickerProps) {
  const { campus, type, disabled } = props;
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

  const candidate = position && (type === 'found'
    ? { kind: 'point', point: position }
    : { kind: 'circle', center: position, radiusM });
  const confirmed = type === 'search'
    ? ('onCircleChange' in props ? props.circle : undefined)
    : validatePostLocation(type, candidate, campus)?.location;
  const mapLocation: PostLocation | null = confirmed ?? (position ? { kind: 'point', point: position } : null);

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
      <LocationMap campus={campus} location={mapLocation} onPick={pick}
        onMapInteraction={props.onMapInteraction} />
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
  error: { color: colors.error },
});
