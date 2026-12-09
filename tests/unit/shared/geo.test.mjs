import assert from 'node:assert/strict';
import test from 'node:test';
import { isInCampus, sampleCampusGeo as campus, validatePostLocation, validateSearchCircle, xuanThuyDemoSearchPoints } from '../../../packages/post-rules/campus-geo.ts';
import { findCameraTarget } from '../../../apps/mobile/src/features/geo/location-effects.ts';
import { campusMapGeometry, circleRing, toLngLat } from '../../../apps/mobile/src/features/geo/map-geometry.ts';

const inside = { latitude: 21.037, longitude: 105.782 };
const outside = { latitude: 21.03499, longitude: 105.782 };
const westOfCampus = { latitude: 21.038, longitude: 105.780 };
const northInside = { latitude: 21.04015, longitude: 105.7823 };
const edge = { latitude: (21.0374653 + 21.0368553) / 2, longitude: (105.7811082 + 105.7816698) / 2 };
const point = point => ({ kind: 'point', point });
const circle = (center, radiusM) => ({ kind: 'circle', center, radiusM });

test('GEO accepts a Found point inside, on an oblique edge and on a vertex', () => {
  for (const position of [inside, northInside, edge, campus.polygon[0], ...Object.values(xuanThuyDemoSearchPoints)]) {
    assert.deepEqual(validatePostLocation('found', point(position), campus), {
      areaId: 'vnu-xuan-thuy', campusVersion: campus.version, location: point(position),
    });
  }
});

test('GEO rejects invalid coordinates, wrong post types and payload fields', () => {
  for (const position of [outside, westOfCampus, { ...edge, longitude: edge.longitude - 1e-6 }, null,
    { ...inside, latitude: NaN }, { ...inside, latitude: 91 }, { ...inside, longitude: Infinity },
    { ...inside, longitude: -181 }, { ...inside, latitude: '21.037' }, { ...inside, altitude: 10 }]) {
    assert.equal(validatePostLocation('found', point(position), campus), undefined);
  }
  assert.equal(validatePostLocation('lost', point(inside), campus), undefined);
  assert.equal(validatePostLocation('found', circle(inside, 10), campus), undefined);
  assert.equal(validatePostLocation('found', { ...point(inside), areaId: 'library' }, campus), undefined);
});

test('GEO checks Lost radius and allows overlap beyond the campus edge', () => {
  for (const radius of [0, -10, Infinity, NaN, campus.maxLostRadiusM + 0.1, '60']) {
    assert.equal(validatePostLocation('lost', circle(edge, radius), campus), undefined);
  }
  assert.deepEqual(validatePostLocation('lost', circle(edge, campus.maxLostRadiusM), campus)?.location,
    circle(edge, campus.maxLostRadiusM));
  assert.equal(validatePostLocation('lost', circle(outside, 5), campus), undefined);
});

test('public search accepts integer radii from 1 through 50 meters', () => {
  for (const radius of [1, 4, 25, 50]) assert.deepEqual(validateSearchCircle(inside, radius, campus), circle(inside, radius));
  for (const radius of [0, 1.5, 51, 100, 400]) assert.equal(validateSearchCircle(inside, radius, campus), undefined);
});

test('native map uses GeoJSON coordinate order and closed circles with a ground radius in meters', () => {
  const { latitude, longitude } = campus.camera;
  const radians = Math.PI / 180;
  assert.deepEqual(toLngLat(campus.camera), [longitude, latitude]);
  for (const radius of [50, 200, 400]) {
    const ring = circleRing(campus.camera, radius);
    assert.deepEqual(ring.at(-1), ring[0]);
    for (const [lng, lat] of ring) {
      const haversine = Math.sin((lat - latitude) * radians / 2) ** 2
        + Math.cos(latitude * radians) * Math.cos(lat * radians) * Math.sin((lng - longitude) * radians / 2) ** 2;
      const distance = 2 * 6_371_008.8 * Math.asin(Math.sqrt(haversine));
      assert.ok(Math.abs(distance - radius) < 0.01);
    }
  }
});

test('campus cutout follows the same boundary used to validate positions', () => {
  const { bounds, mask, outline } = campusMapGeometry(campus.polygon);
  assert.deepEqual(bounds, [105.7811082, 21.0368368, 105.7837541, 21.0409457]);
  const [shell, hole] = mask.coordinates;
  for (const ring of [shell, hole, outline.coordinates]) assert.deepEqual(ring[0], ring.at(-1));
  assert.deepEqual(new Set(hole.map(String)), new Set(campus.polygon.map(p => String(toLngLat(p)))));
});

test('GPS doubles move the camera only with an in-campus fix', async () => {
  const run = (requestPermission, locate) =>
    findCameraTarget({ requestPermission, locate }, point => isInCampus(point, campus), new AbortController().signal, 10);
  const granted = async () => true;
  assert.deepEqual(await run(granted, async () => inside), { kind: 'target', point: inside });
  assert.deepEqual(await run(granted, async () => northInside), { kind: 'target', point: northInside });
  assert.deepEqual(await run(granted, async () => westOfCampus), { kind: 'outside' });
  assert.deepEqual(await run(granted, async () => outside), { kind: 'outside' });
  assert.deepEqual(await run(async () => false, async () => assert.fail('GPS sampled without permission')), { kind: 'denied' });
  assert.deepEqual(await run(granted, async () => { throw new Error('unavailable'); }), { kind: 'failed' });
  let stopped = false;
  assert.deepEqual(await run(granted, signal => new Promise(resolve => signal.addEventListener('abort', () => {
    stopped = true;
    resolve(inside);
  }))), { kind: 'timeout' });
  assert.equal(stopped, true);
});

test('leaving the picker during the permission request suppresses a late fix', async () => {
  const controller = new AbortController();
  let allow;
  const result = findCameraTarget({
    requestPermission: () => new Promise(resolve => { allow = resolve; }),
    locate: () => assert.fail('GPS sampled after closing picker'),
  }, () => true, controller.signal);
  controller.abort();
  allow(true);
  assert.deepEqual(await result, { kind: 'cancelled' });
});
