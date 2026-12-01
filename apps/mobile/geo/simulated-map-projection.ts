import type { CampusGeo, Coordinates } from '../../core/src/modules/posts/campus-geo';

const metersPerLatitudeDegree = 111_195;

export function createMapProjection(
  camera: CampusGeo['camera'],
  center: Coordinates,
  width: number,
  height: number,
  zoom: number,
) {
  const metersPerLongitudeDegree = metersPerLatitudeDegree * Math.cos(camera.latitude * Math.PI / 180);
  const pixelsPerMeter = zoom * Math.min(
    width / (camera.longitudeDelta * metersPerLongitudeDegree),
    height / (camera.latitudeDelta * metersPerLatitudeDegree),
  );
  const pixelsPerLongitudeDegree = pixelsPerMeter * metersPerLongitudeDegree;
  const pixelsPerLatitudeDegree = pixelsPerMeter * metersPerLatitudeDegree;

  return {
    pixelsPerMeter,
    project: (point: Coordinates) => ({
      x: width / 2 + (point.longitude - center.longitude) * pixelsPerLongitudeDegree,
      y: height / 2 - (point.latitude - center.latitude) * pixelsPerLatitudeDegree,
    }),
    unproject: (x: number, y: number): Coordinates => ({
      longitude: center.longitude + (x - width / 2) / pixelsPerLongitudeDegree,
      latitude: center.latitude - (y - height / 2) / pixelsPerLatitudeDegree,
    }),
  };
}
