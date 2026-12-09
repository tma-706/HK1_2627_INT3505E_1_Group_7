import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { client, endpoints } from '../../../performance/core-api/journeys.mjs';

const [, , fixturePath, type] = process.argv;
assert.ok(type === 'found' || type === 'lost', 'Expected an Android publication type');
const fixtures = JSON.parse(await readFile(fixturePath, 'utf8'));
const urls = endpoints();
const core = client(urls);
const owner = await core.login(fixtures.owner, fixtures.password);
const partner = await core.login(fixtures.partner, fixtures.password);
const token = owner.accessToken;
const { items } = await core.api('listMyPosts', `me/posts?type=${type}&limit=50`, 200, { token });
const matches = items.filter(item => item.title === fixtures[type + 'Title']);
assert.equal(matches.length, 1, 'Expected exactly one post created by the APK');
const [post] = matches;
assert.equal(post.type, type);
assert.equal(post.status, 'open');
assert.equal(post.areaId, 'vnu-xuan-thuy');
assert.equal(post.photos.length, 1);

const postPath = 'posts/' + encodeURIComponent(post.postId);
const { location } = await core.api('getMyPostLocation', `me/${postPath}/location`, 200, { token });
assert.equal(location?.kind, type === 'lost' ? 'circle' : 'point');
await core.api('getMyPostLocation', `me/${postPath}/location`, 404, { token: partner.accessToken });

if (type === 'lost') {
  assert.ok(Date.parse(post.occurredAt) < Date.parse(post.occurredUntil));
  await core.api('getPublicPost', postPath, 404);
  await core.api('getPublicPostPhoto', postPath + '/photos/' + encodeURIComponent(post.photos[0].imageId), 404);
} else {
  const publicPost = await core.api('getPublicPost', postPath, 200);
  assert.equal(publicPost.title, post.title);
  assert.equal(publicPost.photos.length, 1);
  assert.equal(publicPost.photos[0]?.imageId, post.photos[0].imageId);
  assert.ok(!Object.hasOwn(publicPost, 'location') && !Object.hasOwn(publicPost, 'privateNote'));
  const { questions } = await core.api('getClaimQuestions', postPath + '/claim-questions', 200, { token: partner.accessToken });
  assert.deepEqual(questions.map(({ text }) => text), ['Ben trong co dau hieu nao']);
}

const photo = new URL(post.photos[0].url);
assert.ok([urls.gateway, urls.media].includes(photo.origin), 'Expected the disposable photo origin');
const response = await fetch(photo, { redirect: 'error', signal: AbortSignal.timeout(5000) });
assert.equal(response.status, 200);
assert.equal(response.headers.get('content-type'), 'image/webp');
const bytes = Buffer.from(await response.arrayBuffer());
assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
