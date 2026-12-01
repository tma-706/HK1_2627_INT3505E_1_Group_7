import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { client, endpoints, check } from '../core-api-sprint-1/journeys.mjs';

const target = client(endpoints());
const email = await target.signup();
const session = await target.login(email);
const title = 'Ví thử hiệu năng Android';
for (let offset = 0; offset < 1000; offset += 8) {
  await Promise.all(Array.from({ length: 8 }, () => target.publish(session.accessToken, 'lost', { title })));
}
await target.page('listMyPosts', 'me/posts', { type: 'lost', limit: '20' }, session.accessToken, data => {
  check(data.items.length === 20 && data.nextCursor && data.items.every(post => post.title === title),
    'mobile_posts_fixture_incomplete');
});
await writeFile(process.argv[2], JSON.stringify({ email, password: 'synthetic-perf-password-01',
  runKey: randomBytes(6).toString('hex') }), { mode: 0o600 });
