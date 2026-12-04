import type { Coordinates } from '@lost-found/post-rules/geo';
import type { LngLat, LngLatBounds } from '@maplibre/maplibre-react-native';

export function toLngLat({ latitude, longitude }: Coordinates): LngLat {
  return [longitude, latitude];
}

export function campusMapGeometry(polygon: readonly Coordinates[]) {
  const ring = polygon.map(toLngLat);
  const longitudes = ring.map(([longitude]) => longitude);
  const latitudes = ring.map(([, latitude]) => latitude);
  const bounds: LngLatBounds = [Math.min(...longitudes), Math.min(...latitudes),
    Math.max(...longitudes), Math.max(...latitudes)];
  const [west, south, east, north] = bounds;
  // This shell extends well past the campus at the minimum zoom.
  const shell: LngLat[] = [[west - 1, south - 1], [east + 1, south - 1], [east + 1, north + 1],
    [west - 1, north + 1], [west - 1, south - 1]];
  const closedRing = [...ring, ring[0]];
  const signedArea = ring.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = closedRing[index + 1];
    return sum + (x - west) * (nextY - south) - (nextX - west) * (y - south);
  }, 0);
  return {
    bounds,
    mask: { type: 'Polygon' as const, coordinates: [shell, signedArea > 0 ? [...closedRing].reverse() : closedRing] },
    outline: { type: 'LineString' as const, coordinates: closedRing },
  };
}

// Build a geographic ring so the ground radius stays fixed as the map zooms.
export function circleRing(center: Coordinates, radiusM: number): LngLat[] {
  const radians = Math.PI / 180;
  const latitude = center.latitude * radians;
  const distance = radiusM / 6_371_008.8;
  const sinLatitude = Math.sin(latitude);
  const cosLatitude = Math.cos(latitude);
  const sinDistance = Math.sin(distance);
  const cosDistance = Math.cos(distance);
  const ring = Array.from({ length: 64 }, (_, index): LngLat => {
    const bearing = -index * Math.PI / 32;
    const targetLatitude = Math.asin(sinLatitude * cosDistance + cosLatitude * sinDistance * Math.cos(bearing));
    const longitudeDelta = Math.atan2(Math.sin(bearing) * sinDistance * cosLatitude,
      cosDistance - sinLatitude * Math.sin(targetLatitude));
    return [center.longitude + longitudeDelta / radians, targetLatitude / radians];
  });
  return [...ring, ring[0]];
}
