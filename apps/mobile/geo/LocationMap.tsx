import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import Constants from 'expo-constants';
import { ActivityIndicator, Button, Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, Polygon, PROVIDER_GOOGLE } from 'react-native-maps';
import type { CampusGeo, Coordinates, PostLocation } from '../../core/src/modules/posts/campus-geo';
import { MAP_WAIT_MS } from './location-effects';
import { SimulatedMap } from './SimulatedMap';

export type CameraHandle = { moveTo: (point: Coordinates) => void };

export type MapSurfaceProps = {
  campus: CampusGeo;
  location: PostLocation | null;
  onPick?: (point: Coordinates) => void;
  onLoaded: () => void;
  onFailure: () => void;
  cameraRef?: Ref<CameraHandle>;
};

export type MapSurface = ComponentType<MapSurfaceProps>;

const androidMapsConfigured = Platform.OS === 'android' && Constants.expoConfig?.extra?.geoAndroidMapsConfigured === true;

export function GoogleMap({ campus, location, onPick, onLoaded, onFailure, cameraRef }: MapSurfaceProps) {
  const attachMap = useCallback((map: MapView | null) => {
    const camera = map ? { moveTo: (center: Coordinates) => map.animateCamera({ center }) } : null;
    if (typeof cameraRef === 'function') cameraRef(camera);
    else if (cameraRef) cameraRef.current = camera;
  }, [cameraRef]);
  useEffect(() => {
    if (!androidMapsConfigured) onFailure();
  }, [onFailure]);
  if (!androidMapsConfigured) return null;
  const position = location?.kind === 'point' ? location.point : location?.center;
  return (
    <MapView
      ref={attachMap}
      provider={PROVIDER_GOOGLE}
      style={StyleSheet.absoluteFill}
      initialRegion={{ ...campus.camera, ...(onPick ? undefined : position) }}
      onMapLoaded={onLoaded}
      onPress={onPick && (event => onPick(event.nativeEvent.coordinate))}
      toolbarEnabled={false}
      showsMyLocationButton={false}
    >
      <Polygon coordinates={[...campus.polygon]} strokeColor="#1E4BDD" fillColor="#1E4BDD14" />
      {position && <Marker coordinate={position} tappable={false} />}
      {location?.kind === 'circle' && <Circle center={location.center} radius={location.radiusM}
        strokeColor="#1E4BDD" fillColor="#1E4BDD38" />}
    </MapView>
  );
}

const defaultMapSurface = androidMapsConfigured ? GoogleMap : SimulatedMap;

export function LocationMap({ surface: Surface = defaultMapSurface, onRetry, ...props }:
  Omit<MapSurfaceProps, 'onLoaded' | 'onFailure'> & { surface?: MapSurface; onRetry?: () => void }) {
  const [attempt, setAttempt] = useState(0);
  return <MapAttempt key={attempt} surface={Surface} {...props} retry={() => {
    onRetry?.();
    setAttempt(n => n + 1);
  }} />;
}

function MapAttempt({ surface: Surface, retry, onPick, ...props }:
  Omit<MapSurfaceProps, 'onLoaded' | 'onFailure'> & { surface: MapSurface; retry: () => void }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const { current: handlers } = useRef({
    onLoaded: () => setStatus(current => current === 'loading' ? 'ready' : current),
    onFailure: () => setStatus('failed'),
  });
  useEffect(() => {
    if (status !== 'loading') return;
    const timer = setTimeout(handlers.onFailure, MAP_WAIT_MS);
    return () => clearTimeout(timer);
  }, [handlers, status]);
  return (
    <View style={styles.frame}>
      {status !== 'failed' && <Surface {...props}
        onPick={onPick && (point => { if (status === 'ready') onPick(point); })}
        {...handlers}
      />}
      {status === 'loading' && <View pointerEvents="none" style={styles.notice}>
        <ActivityIndicator accessibilityLabel="Đang tải nền bản đồ" />
      </View>}
      {status === 'failed' && <View style={styles.notice}>
        <Text accessibilityRole="alert">Không tải được nền bản đồ.</Text>
        <Button title="Thử lại bản đồ" onPress={retry} />
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: 270, overflow: 'hidden', borderRadius: 12, backgroundColor: '#EEF5FF' },
  notice: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8 },
});
