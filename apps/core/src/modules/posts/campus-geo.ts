// Portable GEO rules. This module has no server or SDK dependencies.
export type Coordinates = { latitude: number; longitude: number };
export type PostLocation =
  | { kind: 'point'; point: Coordinates }
  | { kind: 'circle'; center: Coordinates; radiusM: number };
export type GeoPostType = 'found' | 'lost';

export type CampusGeo = {
  areaId: string;
  label: string;
  version: string;
  source: string;
  polygon: readonly Coordinates[];
  camera: Coordinates & { latitudeDelta: number; longitudeDelta: number };
  maxLostRadiusM: number;
};

// Synthetic values for development and tests. Replace with the approved
// polygon, source, camera and maximum as one versioned change before rollout.
export const sampleCampusGeo = {
  areaId: 'vnu-xuan-thuy',
  label: 'VNU Xuân Thủy',
  version: 'geo-v1-dev-1',
  source: 'Synthetic VNU Xuân Thủy polygon for development and testing.',
  polygon: [
    { latitude: 21.035, longitude: 105.779 },
    { latitude: 21.035, longitude: 105.784 },
    { latitude: 21.038, longitude: 105.785 },
    { latitude: 21.039, longitude: 105.781 },
    { latitude: 21.038, longitude: 105.779 },
  ],
  camera: { latitude: 21.037, longitude: 105.782, latitudeDelta: 0.006, longitudeDelta: 0.008 },
  maxLostRadiusM: 200,
} as const satisfies CampusGeo;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function coordinate(value: unknown): Coordinates | undefined {
  const point = record(value);
  if (!point || Object.keys(point).length !== 2) return;
  const { latitude, longitude } = point;
  if (typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90
      && typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180) {
    return { latitude, longitude };
  }
}

// Ray casting in the campus polygon's lon/lat plane. Use a sub-millimeter
// tolerance at an edge to absorb floating-point rounding at projected points.
export function isInCampus(point: Coordinates, campus: CampusGeo): boolean {
  if (!coordinate(point)) return false;
  const { latitude: y, longitude: x } = point;
  const tolerance = 1e-10;
  let inside = false;
  for (let i = 0, j = campus.polygon.length - 1; i < campus.polygon.length; j = i++) {
    const { latitude: y1, longitude: x1 } = campus.polygon[j];
    const { latitude: y2, longitude: x2 } = campus.polygon[i];
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (Math.abs((x - x1) * dy - (y - y1) * dx) <= tolerance * Math.hypot(dx, dy)
        && x >= Math.min(x1, x2) - tolerance && x <= Math.max(x1, x2) + tolerance
        && y >= Math.min(y1, y2) - tolerance && y <= Math.max(y1, y2) + tolerance) return true;
    if ((y1 > y) !== (y2 > y) && x < x1 + (y - y1) * dx / dy) inside = !inside;
  }
  return inside;
}

export function validatePostLocation(type: GeoPostType, value: unknown, campus: CampusGeo) {
  const location = record(value);
  if (!location) return;
  if (type === 'found' && location.kind === 'point' && Object.keys(location).length === 2) {
    const point = coordinate(location.point);
    if (point && isInCampus(point, campus)) {
      return { areaId: campus.areaId, campusVersion: campus.version, location: { kind: 'point', point } } as const;
    }
  }
  if (type === 'lost' && location.kind === 'circle' && Object.keys(location).length === 3) {
    const center = coordinate(location.center);
    const { radiusM } = location;
    if (center && isInCampus(center, campus) && typeof radiusM === 'number'
        && Number.isFinite(radiusM) && radiusM > 0 && radiusM <= campus.maxLostRadiusM) {
      return { areaId: campus.areaId, campusVersion: campus.version, location: { kind: 'circle', center, radiusM } } as const;
    }
  }
}
