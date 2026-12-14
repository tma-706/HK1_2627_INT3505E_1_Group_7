import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, type CameraRef, type InitialViewState, type MapRef } from '@maplibre/maplibre-react-native';
import { colors, Icon } from '../../shared/ui/MobileUI';
import type { MapSurfaceProps } from './LocationMap';
import { campusMapGeometry, circleRing, toLngLat } from './map-geometry';
import { xuanThuyBuildingLabels } from './campus-building-labels';

const framePadding = { top: 34, left: 20, right: 60, bottom: 20 };
const controls = [
  ['zoomIn', 'Phóng to bản đồ', 1],
  ['zoomOut', 'Thu nhỏ bản đồ', -1],
  ['resetMap', 'Về khung mặc định', 0],
] as const;
const credits = [
  ['OpenFreeMap', 'https://openfreemap.org/'],
  ['© OpenMapTiles', 'https://openmaptiles.org/'],
  ['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
] as const;

export function OpenFreeMap({ campus, location, onPick, onLoaded, onFailure, cameraRef, onMapInteraction }: MapSurfaceProps) {
  const position = location?.kind === 'point' ? location.point : location?.center;
  const { bounds, mask, outline } = useMemo(() => campusMapGeometry(campus.polygon), [campus.polygon]);
  const [west, south, east, north] = bounds;
  const [initialViewState] = useState<InitialViewState>(() => {
    if (onPick || !position) return { bounds, padding: framePadding };
    const { latitudeDelta, longitudeDelta } = campus.camera;
    const { latitude, longitude } = position;
    return {
      bounds: [longitude - longitudeDelta / 2, latitude - latitudeDelta / 2,
        longitude + longitudeDelta / 2, latitude + latitudeDelta / 2],
      padding: framePadding,
    };
  });
  const camera = useRef<CameraRef>(null);
  const map = useRef<MapRef>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => () => onMapInteraction?.(false), [onMapInteraction]);
  useImperativeHandle(cameraRef, () => ({
    moveTo: point => camera.current?.easeTo({ center: toLngLat(point), duration: 350 }),
  }), []);

  function loaded() {
    setReady(true);
    onLoaded();
  }

  async function adjustZoom(step: number) {
    if (step === 0) {
      camera.current?.fitBounds(bounds, { padding: framePadding, bearing: 0, pitch: 0, duration: 250 });
      return;
    }
    const zoom = await map.current?.getZoom();
    if (zoom !== undefined) camera.current?.zoomTo(zoom + step, { duration: 200 });
  }

  return <View style={styles.surface}>
    <View testID="campus-map" style={styles.mapArea}
      onTouchStart={() => ready && onMapInteraction?.(true)}
      onTouchEnd={event => { if (event.nativeEvent.touches.length === 0) onMapInteraction?.(false); }}
      onTouchCancel={() => onMapInteraction?.(false)}>
      <Map
        ref={map}
        mapStyle="asset://campus-map/style.json"
        androidView="texture"
        attribution={false}
        dragPan={true}
        touchPitch={false}
        touchRotate={false}
        onDidFinishLoadingMap={loaded}
        onDidFinishRenderingMapFully={loaded}
        onDidFailLoadingMap={onFailure}
        onPress={onPick && (({ nativeEvent: { lngLat: [longitude, latitude] } }) => onPick({ latitude, longitude }))}
      >
        <Camera ref={camera} initialViewState={initialViewState} minZoom={14.5} maxZoom={21}
          maxBounds={onPick ? [west - 0.0004, south - 0.0004, east + 0.0004, north + 0.0004]
            : [west - 0.008, south - 0.008, east + 0.008, north + 0.008]} />
        <GeoJSONSource id="campus-mask" data={mask}>
          <Layer id="outside-campus" type="fill" paint={{ 'fill-color': colors.canvas, 'fill-antialias': false }} />
        </GeoJSONSource>
        <GeoJSONSource id="campus-boundary" data={outline}>
          <Layer id="campus-border" type="line" afterId="outside-campus" paint={{ 'line-color': colors.accent, 'line-width': 2 }} />
        </GeoJSONSource>
        {location?.kind === 'circle' && <GeoJSONSource id="location-area"
          data={{ type: 'Polygon', coordinates: [circleRing(location.center, location.radiusM)] }}>
          <Layer id="location-area-fill" type="fill" beforeId="outside-campus" paint={{ 'fill-color': colors.accent, 'fill-opacity': 0.22 }} />
          <Layer type="line" afterId="location-area-fill" paint={{ 'line-color': colors.accent, 'line-width': 2 }} />
        </GeoJSONSource>}
        {campus.areaId === 'vnu-xuan-thuy' && <GeoJSONSource id="campus-buildings" data={xuanThuyBuildingLabels}>
          <Layer id="campus-building-names" type="symbol" minzoom={17} beforeId="outside-campus"
            layout={{
              'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 17, 11, 20, 14],
              'text-max-width': 10, 'text-padding': 1,
            }}
            paint={{ 'text-color': colors.muted, 'text-halo-color': colors.surface, 'text-halo-width': 1.5 }} />
        </GeoJSONSource>}
        {location && position && <GeoJSONSource id="location-pin" data={{ type: 'Point', coordinates: toLngLat(position) }}>
          <Layer type="circle" afterId="campus-border" paint={{
            'circle-radius': 7, 'circle-color': colors.accent,
            'circle-stroke-color': colors.surface, 'circle-stroke-width': 2,
          }} />
        </GeoJSONSource>}
      </Map>
    </View>
    <View pointerEvents="none" style={styles.boundaryLabel}>
      <Text style={styles.boundaryText}>{campus.label} · Ranh giới tham khảo</Text>
    </View>
    {ready && <View style={styles.controls}>
      {controls.map(([icon, label, step]) => <Pressable key={label} accessibilityRole="button"
        accessibilityLabel={label} onPress={() => void adjustZoom(step).catch(() => {})} style={styles.control}>
        <Icon name={icon} color={colors.accent} />
      </Pressable>)}
    </View>}
    <View style={styles.credits}>
      {credits.map(([label, url]) => <Text key={url} accessibilityRole="link" style={styles.credit}
        onPress={() => void Linking.openURL(url)}>{label}</Text>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: colors.canvas },
  mapArea: { flex: 1 },
  boundaryLabel: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 4,
    borderRadius: 5, backgroundColor: colors.surface },
  boundaryText: { fontSize: 11, color: colors.muted },
  controls: { position: 'absolute', right: 8, top: 40, gap: 4 },
  control: { width: 48, height: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  credits: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 8, paddingHorizontal: 6,
    paddingVertical: 3, backgroundColor: colors.surface },
  credit: { fontSize: 11, textDecorationLine: 'underline', color: colors.muted },
});
