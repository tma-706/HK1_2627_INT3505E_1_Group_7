import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { DraftContext } from '../posts/draft-http.js';
import { bodyRecord, DraftError, requiredText } from '../posts/draft-policy.js';
import { foundPost, publishedQuestions } from '../posts/published-questions.js';
import { enqueuePush } from '../push/outbox.js';

const windowMs = 30 * 24 * 60 * 60 * 1000;
type Answer = { questionId: string; answer: string };
type Claim = { claimId: string; postId: string; status: string; createdAt: Date; updatedAt: Date };

export const claimColumns = `c.claim_id AS "claimId", c.post_id AS "postId", CASE WHEN i.held_by_return IS NOT NULL THEN 'held' ELSE i.status END AS status,
  (SELECT deadline_at FROM public.post_returns WHERE request_id = i.held_by_return) AS "heldUntil",
  i.end_reason AS "endReason", c.created_at AS "createdAt",
  GREATEST(c.created_at, (SELECT max(e.occurred_at) FROM public.post_interaction_events e
    WHERE (e.interaction_kind, e.interaction_id, e.post_id) = (i.interaction_kind, i.interaction_id, i.post_id))) AS "updatedAt"`;
export const submittedClaims = `public.claim_submissions c JOIN public.post_interactions i
  ON (i.interaction_kind, i.interaction_id, i.post_id) = ('claim', c.claim_id, c.post_id)`;

async function requireClaimEligibility(context: DraftContext, postId: string, write: boolean) {
  const post = await foundPost(context, postId, 'claimant', write ? 'write' : 'share');
  const { rows } = await context.client.query<{ expiredRequestId: string | null; deadline: Date }>(`
    SELECT expired.request_id AS "expiredRequestId", expired.deadline_at AS deadline
    FROM public.post_interactions i
    LEFT JOIN public.post_returns expired ON expired.post_id = i.post_id AND expired.status = 'pending'
      AND expired.deadline_at <= clock_timestamp()
    WHERE i.post_id = $1 AND i.interaction_kind = 'claim'
      AND (i.status = 'approved' OR (i.status = 'pending' AND i.sender_account_id = $2))
    ORDER BY i.status LIMIT 1`,
  [postId, context.accountId]);
  const interaction = rows[0];
  if (interaction && !interaction.expiredRequestId) throw new DraftError(409, undefined, 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE');
  if (write && interaction?.expiredRequestId) {
    // Submission already holds the post lock. An eligible new claim can settle the old round
    // immediately even if the Worker has yet to process its deadline.
    await context.client.query("SELECT public.finish_post_return($1, 'expired', $2, NULL)",
      [interaction.expiredRequestId, interaction.deadline]);
  }
  return post;
}

export async function claimQuestions(context: DraftContext, postId: string) {
  await requireClaimEligibility(context, postId, false);
  if (await claimQuotaWait(context, postId, context.at)) {
    throw new DraftError(409, undefined, 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE');
  }
  const questions = await publishedQuestions(context.client, postId);
  if (!questions.length) throw new DraftError(409, undefined, 'ACTIVE_CLAIM_OR_POST_UNAVAILABLE');
  return questions;
}

function claimAnswers(body: unknown): Answer[] {
  const { answers } = bodyRecord(body, ['answers']);
  if (!Array.isArray(answers) || answers.length < 1 || answers.length > 3) {
    throw new DraftError(400, 'answers', 'INVALID_COUNT');
  }
  return answers.map(value => {
    const answer = bodyRecord(value, ['questionId', 'answer']);
    return {
      questionId: requiredText(answer.questionId, 'answers', 1, 24576),
      answer: requiredText(answer.answer, 'answers', 1, 24576),
    };
  });
}

async function claimQuotaWait({ client, accountId }: DraftContext, postId: string, at: Date) {
  const cutoff = new Date(+at - windowMs);
  const attempts = await client.query<{ occurred_at: Date }>(`
    SELECT e.occurred_at FROM public.post_interaction_events e
    JOIN public.post_interactions i USING (interaction_kind, interaction_id, post_id)
    WHERE e.post_id = $1 AND e.event_type = 'claimSubmitted' AND i.sender_account_id = $2
      AND e.occurred_at > $3
    ORDER BY e.occurred_at DESC LIMIT 3`, [postId, accountId, cutoff]);
  if (attempts.rows.length === 3) {
    return Math.max(1, Math.ceil((+attempts.rows[2].occurred_at - +cutoff) / 1000));
  }
}

export async function submitVerificationClaim(context: DraftContext, postId: string, body: unknown) {
  const { client, accountId } = context;
  const { author_account_id: recipientId } = await requireClaimEligibility(context, postId, true);
  if (!recipientId) throw new DraftError(404);
  const answers = claimAnswers(body);
  const questions = await publishedQuestions(client, postId);
  const submitted = new Map(answers.map(answer => [answer.questionId, answer.answer]));
  if (!questions.length || answers.length !== questions.length || questions.some(question => !submitted.has(question.questionId))) {
    throw new DraftError(422, 'answers', 'CLAIM_QUESTIONS_CHANGED');
  }
  const { rows: [{ at }] } = await client.query<{ at: Date }>('SELECT clock_timestamp() AS at');
  const retryAfter = await claimQuotaWait(context, postId, at);
  if (retryAfter) throw new DraftError(429, undefined, 'CLAIM_ATTEMPT_LIMIT', retryAfter);
  const claimId = randomUUID();
  await client.query(`
    INSERT INTO public.post_interactions (interaction_kind, interaction_id, post_id, post_type,
      sender_account_id, status, author_readable)
    VALUES ('claim', $1, $2, 'found', $3, 'pending', true)`, [claimId, postId, accountId]);
  await client.query(`INSERT INTO public.claim_submissions (claim_id, post_id, created_at)
    VALUES ($1, $2, $3)`, [claimId, postId, at]);
  for (const { questionId, answer } of answers) {
    await client.query(`
      INSERT INTO public.claim_verification_answers (claim_id, post_id, question_id, answer)
      VALUES ($1, $2, $3, $4)`, [claimId, postId, questionId, answer]);
  }
  await client.query(`
    INSERT INTO public.post_interaction_events (event_id, interaction_kind, interaction_id, post_id, event_type, occurred_at)
    VALUES ($1, 'claim', $2, $3, 'claimSubmitted', $4)`, [randomUUID(), claimId, postId, at]);
  await client.query(`
    INSERT INTO public.activity_notification_outbox (event, resource_id, recipient_account_id, created_at)
    SELECT 'newClaim', $1, author_account_id, $3 FROM public.posts WHERE post_id = $2`, [claimId, postId, at]);
  await enqueuePush(client, { eventId: claimId, recipientId, type: 'newClaim' });
  await client.query(`UPDATE public.posts SET first_claim_at = $2
    WHERE post_id = $1 AND first_claim_at IS NULL`, [postId, at]);
  return claimView(client, { claimId, postId, status: 'pending', createdAt: at, updatedAt: at });
}

async function claimView(client: PoolClient, claim: Claim & { conversationId?: string | null }) {
  const { rows: answers } = await client.query<Answer>(`
    SELECT a.question_id AS "questionId", a.answer
    FROM public.claim_verification_answers a
    JOIN public.published_verification_questions q USING (post_id, question_id)
    WHERE a.claim_id = $1 AND a.post_id = $2 ORDER BY q.position`, [claim.claimId, claim.postId]);
  return { ...claim, answers, conversationId: claim.conversationId ?? null };
}

export async function readVerificationClaim(context: DraftContext, postId: string, claimId: string) {
  if (postId.includes('\0') || claimId.includes('\0')) throw new DraftError(400);
  const { rows: [claim] } = await context.client.query<Claim & { conversationId: string | null }>(`
    SELECT ${claimColumns}, chat.conversation_id AS "conversationId"
    FROM ${submittedClaims}
    JOIN public.posts p ON p.post_id = c.post_id
    LEFT JOIN public.claim_conversations chat ON chat.claim_id = c.claim_id
    WHERE c.claim_id = $1 AND c.post_id = $2
      AND (i.sender_account_id = $3 OR (p.author_account_id = $3 AND i.author_readable))`, [claimId, postId, context.accountId]);
  if (!claim) throw new DraftError(404);
  return claimView(context.client, claim);
}
