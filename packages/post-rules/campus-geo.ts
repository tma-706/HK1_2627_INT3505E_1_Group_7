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

// OpenStreetMap way 1582527687 v1 (ODbL), cross-checked against VNU’s
// published access map for its 144 Xuân Thủy campus.
export const sampleCampusGeo = {
  areaId: 'vnu-xuan-thuy',
  label: 'VNU Xuân Thủy',
  version: 'geo-v1-osm-1',
  source: 'https://www.openstreetmap.org/way/1582527687/history/1',
  polygon: [
    { latitude: 21.0390683, longitude: 105.7826280 },
    { latitude: 21.0385571, longitude: 105.7826177 },
    { latitude: 21.0385333, longitude: 105.7837541 },
    { latitude: 21.0378984, longitude: 105.7837362 },
    { latitude: 21.0378999, longitude: 105.7836791 },
    { latitude: 21.0379183, longitude: 105.7829679 },
    { latitude: 21.0375890, longitude: 105.7829618 },
    { latitude: 21.0375929, longitude: 105.7828140 },
    { latitude: 21.0375353, longitude: 105.7828137 },
    { latitude: 21.0374965, longitude: 105.7828123 },
    { latitude: 21.0374741, longitude: 105.7828115 },
    { latitude: 21.0374782, longitude: 105.7826812 },
    { latitude: 21.0374820, longitude: 105.7825608 },
    { latitude: 21.0372175, longitude: 105.7825536 },
    { latitude: 21.0372204, longitude: 105.7824597 },
    { latitude: 21.0372225, longitude: 105.7823937 },
    { latitude: 21.0371086, longitude: 105.7823899 },
    { latitude: 21.0370663, longitude: 105.7823883 },
    { latitude: 21.0369287, longitude: 105.7823848 },
    { latitude: 21.0369037, longitude: 105.7823839 },
    { latitude: 21.0368368, longitude: 105.7823818 },
    { latitude: 21.0368411, longitude: 105.7822148 },
    { latitude: 21.0368415, longitude: 105.7821928 },
    { latitude: 21.0368420, longitude: 105.7821569 },
    { latitude: 21.0368435, longitude: 105.7820590 },
    { latitude: 21.0368452, longitude: 105.7819415 },
    { latitude: 21.0368553, longitude: 105.7816698 },
    { latitude: 21.0374653, longitude: 105.7811082 },
    { latitude: 21.0377946, longitude: 105.7811205 },
    { latitude: 21.0378225, longitude: 105.7811222 },
    { latitude: 21.0378519, longitude: 105.7811241 },
    { latitude: 21.0383098, longitude: 105.7811369 },
    { latitude: 21.0383643, longitude: 105.7811384 },
    { latitude: 21.0385114, longitude: 105.7811452 },
    { latitude: 21.0395360, longitude: 105.7811843 },
    { latitude: 21.0395352, longitude: 105.7812180 },
    { latitude: 21.0396451, longitude: 105.7812221 },
    { latitude: 21.0397424, longitude: 105.7812254 },
    { latitude: 21.0397433, longitude: 105.7811902 },
    { latitude: 21.0398152, longitude: 105.7811927 },
    { latitude: 21.0402446, longitude: 105.7812053 },
    { latitude: 21.0402731, longitude: 105.7812061 },
    { latitude: 21.0402973, longitude: 105.7812068 },
    { latitude: 21.0407280, longitude: 105.7812196 },
    { latitude: 21.0407300, longitude: 105.7812072 },
    { latitude: 21.0408378, longitude: 105.7812103 },
    { latitude: 21.0408357, longitude: 105.7813527 },
    { latitude: 21.0408329, longitude: 105.7814900 },
    { latitude: 21.0408311, longitude: 105.7815372 },
    { latitude: 21.0408278, longitude: 105.7817113 },
    { latitude: 21.0409457, longitude: 105.7817148 },
    { latitude: 21.0409317, longitude: 105.7821721 },
    { latitude: 21.0409228, longitude: 105.7825279 },
    { latitude: 21.0409198, longitude: 105.7826173 },
    { latitude: 21.0409177, longitude: 105.7826731 },
    { latitude: 21.0408964, longitude: 105.7833398 },
    { latitude: 21.0405544, longitude: 105.7833288 },
    { latitude: 21.0405204, longitude: 105.7833277 },
    { latitude: 21.0404151, longitude: 105.7833242 },
    { latitude: 21.0399136, longitude: 105.7833080 },
    { latitude: 21.0395460, longitude: 105.7832961 },
    { latitude: 21.0395123, longitude: 105.7832950 },
    { latitude: 21.0392001, longitude: 105.7832849 },
    { latitude: 21.0391878, longitude: 105.7832845 },
    { latitude: 21.0391880, longitude: 105.7832814 },
    { latitude: 21.0391934, longitude: 105.7831167 },
    { latitude: 21.0391980, longitude: 105.7829795 },
    { latitude: 21.0392020, longitude: 105.7828593 },
    { latitude: 21.0390635, longitude: 105.7828547 },
    { latitude: 21.0390665, longitude: 105.7827421 },
    { latitude: 21.0390678, longitude: 105.7826844 },
  ],
  camera: { latitude: 21.0389, longitude: 105.78243, latitudeDelta: 0.0042, longitudeDelta: 0.0027 },
  maxLostRadiusM: 200,
} as const satisfies CampusGeo;

export const xuanThuyDemoSearchPoints = {
  library: { latitude: 21.0383464, longitude: 105.7833447 },
  sports: { latitude: 21.0399434, longitude: 105.7821918 },
} as const satisfies Record<string, Coordinates>;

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

export type SearchCircle = Extract<PostLocation, { kind: 'circle' }>;
export const searchRadius = { min: 1, max: 50 };

export function isWithinRadius(center: Coordinates, point: Coordinates, radiusM: number): boolean {
  const radians = Math.PI / 180;
  const latDelta = (point.latitude - center.latitude) * radians;
  const lngDelta = (point.longitude - center.longitude) * radians;
  const haversine = Math.sin(latDelta / 2) ** 2 +
    Math.cos(center.latitude * radians) * Math.cos(point.latitude * radians) * Math.sin(lngDelta / 2) ** 2;
  return 12_742_017.6 * Math.asin(Math.sqrt(Math.min(1, haversine))) <= radiusM;
}

export function validateSearchCircle(center: Coordinates, radiusM: number, campus: CampusGeo): SearchCircle | undefined {
  if (!isInCampus(center, campus) || !Number.isInteger(radiusM) || radiusM < searchRadius.min || radiusM > searchRadius.max) return;
  return { kind: 'circle', center, radiusM };
}
