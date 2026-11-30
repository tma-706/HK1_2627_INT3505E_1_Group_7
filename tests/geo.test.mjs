import assert from 'node:assert/strict';
import test from 'node:test';
import { isInCampus, sampleCampusGeo as campus, validatePostLocation } from '../apps/core/dist/modules/posts/campus-geo.js';
import { findCameraTarget } from '../apps/mobile/geo/location-effects.ts';

const inside = { latitude: 21.037, longitude: 105.782 };
const outside = { latitude: 21.03499, longitude: 105.782 };
const edge = { latitude: 21.0365, longitude: 105.7845 };
const point = point => ({ kind: 'point', point });
const circle = (center, radiusM) => ({ kind: 'circle', center, radiusM });

test('GEO accepts a Found point inside, on an oblique edge and on a vertex', () => {
  for (const position of [inside, edge, campus.polygon[0]]) {
    assert.deepEqual(validatePostLocation('found', point(position), campus), {
      areaId: 'vnu-xuan-thuy', campusVersion: campus.version, location: point(position),
    });
  }
});

test('GEO rejects invalid coordinates, wrong post types and payload fields', () => {
  for (const position of [outside, { ...edge, longitude: edge.longitude + 1e-6 }, null,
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

test('GPS doubles move the camera only with an in-campus fix', async () => {
  const run = (requestPermission, locate) =>
    findCameraTarget({ requestPermission, locate }, point => isInCampus(point, campus), new AbortController().signal, 10);
  const granted = async () => true;
  assert.deepEqual(await run(granted, async () => inside), { kind: 'target', point: inside });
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
