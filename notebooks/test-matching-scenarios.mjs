import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { matchingContextScores } from '../apps/core/dist/modules/matching/matching-context.js';
import { rankCandidates } from '../apps/core/dist/modules/matching/semantic-suggestions.js';
import { configuredSemanticMatcher } from '../apps/core/dist/modules/matching/siglip.js';

const sharp = createRequire(new URL('../apps/core/package.json', import.meta.url))('sharp');
const cases = readFileSync(new URL('./lost_found_10_test_cases.jsonl', import.meta.url), 'utf8')
  .split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
assert.equal(cases.length, 10, 'Expected 10 matching scenarios');

const live = process.argv.includes('--live');
const matcher = live ? configuredSemanticMatcher() : undefined;
if (live && !matcher) throw new Error('Set LF_MATCHING_ORIGIN and LF_MATCHING_TOKEN for --live');
const threshold = matcher?.minScore ?? 0.90;
const tolerance = 1e-6;
const image = live ? undefined : await sharp({
  create: { width: 2, height: 2, channels: 3, background: 'white' },
}).webp().toBuffer();
const imageRoot = resolve(process.env.LF_MATCHING_TEST_IMAGE_ROOT || '.local/siglip2/data');
const storage = { readAvatar: async key => live ? readFile(resolve(imageRoot, key)) : image };

function context(post) {
  return {
    latitude: post.latitude,
    longitude: post.longitude,
    radius: post.radiusM,
    occurredAt: new Date(post.occurredAt),
    occurredUntil: post.occurredUntil == null ? null : new Date(post.occurredUntil),
    photoKeys: post.images,
  };
}

const report = [];
for (const testCase of cases) {
  const { test_case_id: caseId, score_fixture: fixture } = testCase;
  const { query, candidates } = fixture;
  const contexts = new Map([query, ...candidates].map(post => [post.report_id, context(post)]));
  const contextScores = new Map(candidates.map(post => [
    post.report_id, matchingContextScores(contexts.get(query.report_id), contexts.get(post.report_id)),
  ]));
  const foundById = new Map([...testCase.positive_examples, testCase.negative_example].map(post => [post.report_id, post]));
  const snapshots = candidates.map(post => ({
    postId: post.report_id, categoryId: 'other',
    title: live ? foundById.get(post.report_id).title : post.report_id,
    description: live ? foundById.get(post.report_id).description : '', privateNote: null,
  }));
  const lost = {
    postId: query.report_id, categoryId: 'other',
    title: live ? testCase.query.title : query.report_id,
    description: live ? testCase.query.description : 'Lost item',
  };
  const rank = async (input, items) => {
    assert.equal(Boolean(input.imageBase64), query.images.length > 0, `${caseId} Lost image`);
    assert.deepEqual(items.map(item => [item.postId, Boolean(item.imageBase64)]),
      candidates.map(post => [post.report_id, post.images.length > 0]),
      `${caseId} Found images in ${imageRoot}`);
    if (matcher) return matcher.rank(input, items);
    return candidates.map(({ mocked_siglip_scores: scores }) => ({
      ...scores,
      titleScore: scores.titleScore ?? null,
      imagePairScore: scores.imagePairScore ?? null,
      crossModalScore: scores.crossModalScore ?? null,
    }));
  };

  const { scores } = await rankCandidates({ rank, minScore: -1 }, lost, snapshots, contexts, storage);
  if (live) {
    const relevant = new Set(testCase.expected.relevant_found_report_ids);
    for (const post of candidates) {
      const index = scores.findIndex(item => item.candidatePostId === post.report_id);
      const result = scores[index];
      const { location, time } = contextScores.get(post.report_id);
      report.push({
        case: caseId, candidate: post.report_id, relevant: relevant.has(post.report_id),
        title: result?.titleScore?.toFixed(4), description: result?.textScore?.toFixed(4),
        imagePair: result?.imagePairScore?.toFixed(4), crossModal: result?.crossModalScore?.toFixed(4),
        location: location ?? null, time: Number(time.toFixed(4)),
        actual: result?.score.toFixed(8) ?? null,
        rank: result ? index + 1 : null,
        passesThreshold: Boolean(result && result.score >= threshold),
      });
    }
    continue;
  }
  assert.deepEqual(scores.map(item => item.candidatePostId), fixture.expected_score_order, `${caseId} ranking`);

  const { scores: suggestions } = await rankCandidates({ rank, minScore: threshold }, lost, snapshots, contexts, storage);
  const expectedById = new Map(candidates.map(post => [post.report_id, post.expected.score]));
  const expectedSuggestions = fixture.expected_score_order.filter(id => expectedById.get(id) >= threshold);
  assert.deepEqual(suggestions.map(item => item.candidatePostId), expectedSuggestions, `${caseId} suggestion threshold`);

  const scoresById = new Map(scores.map((item, index) => [
    item.candidatePostId, { rank: index + 1, score: item.score },
  ]));
  for (const { report_id: postId, expected } of candidates) {
    const actual = scoresById.get(postId);
    const { location, time } = contextScores.get(postId);
    if (expected.score === null) {
      assert.equal(actual, undefined, `${caseId} ${postId} should be excluded`);
    } else {
      assert.equal(location ?? null, expected.spaceScore, `${caseId} ${postId} location score`);
      assert.ok(Math.abs(time - expected.timeScore) <= tolerance, `${caseId} ${postId} time score`);
      assert.ok(actual && Math.abs(actual.score - expected.score) <= tolerance,
        `${caseId} ${postId}: expected ${expected.score}, got ${actual?.score}`);
    }
    report.push({
      case: caseId, candidate: postId, expectedMode: expected.mode,
      location: location ?? null, time: Number(time.toFixed(4)),
      expected: expected.score, actual: actual ? Number(actual.score.toFixed(8)) : null,
      rank: actual?.rank ?? null, passesThreshold: suggestions.some(item => item.candidatePostId === postId),
    });
  }
}

console.table(report);
if (live) {
  const relevantRows = report.filter(row => row.relevant);
  const topRelevant = report.filter(row => row.relevant && row.rank === 1).length;
  const positiveCases = new Set(relevantRows.map(row => row.case)).size;
  const suggested = report.filter(row => row.passesThreshold);
  const correct = suggested.filter(row => row.relevant).length;
  console.log(`Live SigLIP 2: ${cases.length} scenarios, ${report.length} candidates.`);
  console.log(`Relevant at rank 1: ${topRelevant}/${positiveCases} scenarios with a relevant candidate.`);
  console.log(`Threshold ${threshold.toFixed(2)}: ${correct}/${relevantRows.length} relevant candidates suggested, ${suggested.length - correct} irrelevant suggestions.`);
} else {
  console.log(`Passed ${cases.length} scenarios and ${report.length} candidate checks (threshold ${threshold.toFixed(2)}).`);
}
