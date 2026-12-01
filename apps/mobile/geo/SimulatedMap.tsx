import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import type { Coordinates } from '../../core/src/modules/posts/campus-geo';
import type { MapSurfaceProps } from './LocationMap';
import { createMapProjection } from './simulated-map-projection';

const roads = [
  [[-0.85, -0.38], [0.85, -0.38]],
  [[-0.29, -0.38], [-0.29, 0.46]],
  [[-0.57, 0.24], [0.47, 0.24]],
  [[0.22, -0.38], [0.16, 0.24]],
  [[-0.29, -0.07], [0.25, -0.07]],
] as const;

const landmarks = [
  { east: -0.12, north: 0.13, width: 112, height: 52, label: 'Khu học tập' },
  { east: 0.035, north: 0.08, width: 74, height: 72, label: 'Sân giữa' },
  { east: -0.13, north: -0.23, width: 106, height: 49, label: 'Thư viện' },
  { east: 0.10, north: -0.22, width: 90, height: 55 },
  { east: 0.29, north: 0.05, width: 78, height: 43 },
];

type ScreenPoint = { x: number; y: number };
type TouchStart = ScreenPoint & { center: Coordinates; dragged: boolean };

function MapLine({ from, to, color, thickness }: {
  from: ScreenPoint; to: ScreenPoint; color: string; thickness: number;
}) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return <View style={{
    position: 'absolute',
    left: (from.x + to.x - length) / 2,
    top: (from.y + to.y - thickness) / 2,
    width: length,
    height: thickness,
    borderRadius: thickness / 2,
    backgroundColor: color,
    transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
  }} />;
}

export function SimulatedMap({ campus, location, onPick, onLoaded, cameraRef }: MapSurfaceProps) {
  const position = location?.kind === 'point' ? location.point : location?.center;
  const [center, setCenter] = useState(() => onPick ? campus.camera : position ?? campus.camera);
  const [zoom, setZoom] = useState(1);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const touchStart = useRef<TouchStart>(null);
  const ready = width > 0 && height > 0;

  useImperativeHandle(cameraRef, () => ({ moveTo: setCenter }), []);
  useEffect(() => {
    if (ready) onLoaded();
  }, [onLoaded, ready]);

  const { project, unproject, pixelsPerMeter } = createMapProjection(campus.camera, center, width, height, zoom);
  const marker = position && project(position);
  const radius = location?.kind === 'circle' ? location.radiusM * pixelsPerMeter : 0;
  const boundary = campus.polygon.map(project);
  const backdropPoint = (east: number, north: number) => project({
    longitude: campus.camera.longitude + east * campus.camera.longitudeDelta,
    latitude: campus.camera.latitude + north * campus.camera.latitudeDelta,
  });

  function drag(event: GestureResponderEvent) {
    const start = touchStart.current;
    if (!start) return;
    const dx = event.nativeEvent.pageX - start.x;
    const dy = event.nativeEvent.pageY - start.y;
    if (Math.hypot(dx, dy) < 6 && !start.dragged) return;
    start.dragged = true;
    const { unproject: pointAtDragStart } = createMapProjection(campus.camera, start.center, width, height, zoom);
    setCenter(pointAtDragStart(width / 2 - dx, height / 2 - dy));
  }

  function pick(event: GestureResponderEvent) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || start.dragged) return;
    const { pageX, pageY, locationX, locationY } = event.nativeEvent;
    if (Math.hypot(pageX - start.x, pageY - start.y) < 6) onPick?.(unproject(locationX, locationY));
  }

  return (
    <View style={styles.map} onLayout={({ nativeEvent: { layout } }) => setSize(layout)}>
      {ready && <>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {roads.map(([from, to], index) => {
            const start = backdropPoint(from[0], from[1]);
            const end = backdropPoint(to[0], to[1]);
            const thickness = (index === 0 ? 12 : 6) * zoom;
            return <View key={index} style={StyleSheet.absoluteFill}>
              <MapLine from={start} to={end} color="#CCD9CA" thickness={thickness + 2} />
              <MapLine from={start} to={end} color="#FAFAF0" thickness={thickness} />
            </View>;
          })}
          {landmarks.map(({ east, north, width: blockWidth, height: blockHeight, label }) => {
            const { x, y } = backdropPoint(east, north);
            const w = blockWidth * pixelsPerMeter;
            const h = blockHeight * pixelsPerMeter;
            return <View key={east} style={[styles.landmark, {
              left: x - w / 2, top: y - h / 2, width: w, height: h,
            }]}>
              {label && <Text numberOfLines={1} style={styles.landmarkLabel}>{label}</Text>}
            </View>;
          })}
          {boundary.map((from, index) => <MapLine key={index}
            from={from} to={boundary[(index + 1) % boundary.length]} color="#378362" thickness={2} />)}
          {marker && radius > 0 && <View style={[styles.radius, {
            left: marker.x - radius, top: marker.y - radius,
            width: radius * 2, height: radius * 2, borderRadius: radius,
          }]} />}
          {marker && <View style={[styles.marker, {
            left: marker.x - 8, top: marker.y - 8,
            backgroundColor: location?.kind === 'circle' ? '#275FC1' : '#B74730',
          }]} />}
        </View>
        <View style={StyleSheet.absoluteFill}
          accessibilityRole={onPick ? 'button' : 'image'} accessible
          accessibilityLabel={onPick ? 'Bản đồ giả lập. Kích hoạt để chọn tâm khung nhìn.' : 'Bản đồ vị trí giả lập'}
          accessibilityActions={onPick && [{ name: 'activate' }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'activate') onPick?.(unproject(width / 2, height / 2));
          }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={({ nativeEvent }) => {
            touchStart.current = { x: nativeEvent.pageX, y: nativeEvent.pageY, center, dragged: false };
          }}
          onResponderMove={drag} onResponderRelease={pick}
          onResponderTerminationRequest={() => false}
          onResponderTerminate={() => { touchStart.current = null; }}
        />
        <View pointerEvents="none" style={styles.caption}>
          <Text style={styles.campus}>{campus.label}</Text>
          <Text style={styles.captionDetail}>Bản đồ giả lập</Text>
        </View>
        <View style={styles.controls}>
          <MapControl label="Phóng to" symbol="+" disabled={zoom >= 2.5} onPress={() => setZoom(z => Math.min(2.5, z + 0.5))} />
          <MapControl label="Thu nhỏ" symbol="−" disabled={zoom <= 1} onPress={() => setZoom(z => Math.max(1, z - 0.5))} />
          <MapControl label="Về khung khuôn viên" symbol="⌂" onPress={() => { setCenter(campus.camera); setZoom(1); }} />
        </View>
      </>}
    </View>
  );
}

function MapControl({ label, symbol, onPress, disabled }: {
  label: string; symbol: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={[styles.control, disabled && styles.disabledControl]}>
    <Text style={styles.controlSymbol}>{symbol}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  map: { flex: 1, backgroundColor: '#E6F1E6' },
  landmark: {
    position: 'absolute', borderRadius: 4, backgroundColor: '#F1E9D7', borderColor: '#D8CBAC', borderWidth: 1,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  landmarkLabel: { color: '#514A39', fontSize: 8, maxWidth: '100%' },
  radius: { position: 'absolute', backgroundColor: '#275FC135', borderColor: '#275FC1', borderWidth: 2 },
  marker: { position: 'absolute', width: 16, height: 16, borderRadius: 8, borderColor: '#FFFFFF', borderWidth: 2 },
  caption: { position: 'absolute', left: 8, top: 8, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, backgroundColor: '#FFFFFF' },
  campus: { color: '#193B2D', fontWeight: '700', fontSize: 12 },
  captionDetail: { color: '#426252', fontSize: 10 },
  controls: { position: 'absolute', bottom: 8, right: 8, gap: 4 },
  control: { width: 44, height: 44, borderRadius: 6, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  disabledControl: { opacity: 0.5 },
  controlSymbol: { color: '#193B2D', fontSize: 22, lineHeight: 25 },
});
