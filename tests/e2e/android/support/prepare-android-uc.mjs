import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { sql } from '../../../integration/fixtures.mjs';
import { client, endpoints } from '../../../performance/core-api/journeys.mjs';

const target = client(endpoints());
const owner = await target.signup();
const partner = await target.signup();
const ownerSession = await target.login(owner);
const partnerSession = await target.login(partner);
const answer = 'Duong chi xanh trong vi.';

async function prepare(title) {
  const { postId } = await target.publish(ownerSession.accessToken, 'found', { title });
  const path = 'posts/' + encodeURIComponent(postId);
  const token = partnerSession.accessToken;
  const { questions } = await target.api('getClaimQuestions', path + '/claim-questions', 200, { token });
  const { claimId } = await target.api('submitClaim', path + '/claims', 201, {
    token, method: 'POST', body: { answers: questions.map(({ questionId }) => ({ questionId, answer })) },
  });
  return { title, postId, claimId };
}

const rejected = await prepare('Ví thử nghiệm từ chối');
const approved = await prepare('Ví thử nghiệm trao trả');
// Leave a distinctive row on page two without registering 20 additional accounts.
for (const id of [rejected.postId, partnerSession.accountId]) assert.match(id, /^[a-f0-9-]{36}$/);
sql(`WITH historical_claims AS (
  INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
    sender_account_id, status, author_readable)
  SELECT 'claim', gen_random_uuid()::text, '${rejected.postId}', 'found', '${partnerSession.accountId}',
    CASE WHEN n = 20 THEN 'withdrawn' ELSE 'rejected' END, true
  FROM generate_series(1, 20) AS n RETURNING interaction_id, post_id, status
)
INSERT INTO public.claim_submissions (claim_id, post_id, created_at)
SELECT interaction_id, post_id, clock_timestamp() - CASE WHEN status = 'withdrawn'
  THEN interval '2 days' ELSE interval '1 day' END FROM historical_claims`);
await writeFile(process.argv[2], JSON.stringify({
  owner, partner, approved, rejected, answer, password: 'synthetic-perf-password-01',
}), { mode: 0o600 });
