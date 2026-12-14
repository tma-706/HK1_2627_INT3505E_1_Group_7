import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Button, Platform, StyleSheet, Text, TurboModuleRegistry, View } from 'react-native';
import type { CampusGeo, Coordinates, PostLocation } from '@lost-found/post-rules/geo';
import { colors } from '../../shared/ui/MobileUI';
import { MAP_WAIT_MS } from './location-effects';

export type CameraHandle = { moveTo: (point: Coordinates) => void };

export type MapSurfaceProps = {
  campus: CampusGeo;
  location: PostLocation | null;
  onPick?: (point: Coordinates) => void;
  onMapInteraction?: (active: boolean) => void;
  onLoaded: () => void;
  onFailure: () => void;
  cameraRef?: Ref<CameraHandle>;
};

// MapLibre's native modules are resolved at import time. Check before loading it.
const NativeMap: ComponentType<MapSurfaceProps> | undefined = Platform.OS === 'android'
  && TurboModuleRegistry.get('MLRNMapViewModule')
  ? (require('./OpenFreeMap') as typeof import('./OpenFreeMap')).OpenFreeMap
  : undefined;

type MapProps = Omit<MapSurfaceProps, 'onLoaded' | 'onFailure'>;

export function LocationMap({ onRetry, ...props }: MapProps & { onRetry?: () => void }) {
  const [attempt, setAttempt] = useState(0);
  if (!NativeMap) return <View style={styles.unavailable}>
    <Text accessibilityRole="alert">Bản đồ cần bản ứng dụng Android có MapLibre.</Text>
  </View>;
  return <MapAttempt key={attempt} surface={NativeMap} {...props} retry={() => {
    onRetry?.();
    setAttempt(n => n + 1);
  }} />;
}

function MapAttempt({ surface: Surface, retry, onPick, cameraRef, ...props }:
  MapProps & { surface: ComponentType<MapSurfaceProps>; retry: () => void }) {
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
        cameraRef={status === 'ready' ? cameraRef : undefined}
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
  frame: { height: 270, overflow: 'hidden', borderRadius: 12, backgroundColor: colors.surface },
  unavailable: { padding: 16, borderRadius: 12, backgroundColor: colors.surface },
  notice: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8 },
});
