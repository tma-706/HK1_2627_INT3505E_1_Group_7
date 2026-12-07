import { sampleCampusGeo, xuanThuyDemoSearchPoints, type Coordinates, type SearchCircle } from '@lost-found/post-rules/geo';

// These points represent public fixture subareas. Author-only pins stay private.
export const searchGeometryVersion = sampleCampusGeo.version + ':public-subareas-dev-2';
const representatives: ReadonlyArray<readonly [string, Coordinates]> = [
  ['xuan-thuy-library', xuanThuyDemoSearchPoints.library],
  ['xuan-thuy-sports', xuanThuyDemoSearchPoints.sports],
];

const radians = Math.PI / 180;
const earthRadiusM = 6_371_008.8;

export function matchingPublicSearchAreas({ center, radiusM }: SearchCircle): string[] {
  return representatives.filter(([, point]) => {
    const latDelta = (point.latitude - center.latitude) * radians;
    const lngDelta = (point.longitude - center.longitude) * radians;
    const haversine = Math.sin(latDelta / 2) ** 2 +
      Math.cos(center.latitude * radians) * Math.cos(point.latitude * radians) * Math.sin(lngDelta / 2) ** 2;
    const distance = 2 * earthRadiusM * Math.asin(Math.sqrt(Math.min(1, haversine)));
    return distance <= radiusM;
  }).map(([id]) => id);
}
