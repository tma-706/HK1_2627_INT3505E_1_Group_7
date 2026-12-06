import { isWithinRadius, sampleCampusGeo, xuanThuyDemoSearchPoints, type Coordinates, type SearchCircle } from '@lost-found/post-rules/geo';

// These points represent public fixture subareas. Author-only pins stay private.
export const searchGeometryVersion = sampleCampusGeo.version + ':public-subareas-dev-2';
const representatives: ReadonlyArray<readonly [string, Coordinates]> = [
  ['xuan-thuy-library', xuanThuyDemoSearchPoints.library],
  ['xuan-thuy-sports', xuanThuyDemoSearchPoints.sports],
];

export function matchingPublicSearchAreas({ center, radiusM }: SearchCircle): string[] {
  return representatives.filter(([, point]) => isWithinRadius(center, point, radiusM)).map(([id]) => id);
}
