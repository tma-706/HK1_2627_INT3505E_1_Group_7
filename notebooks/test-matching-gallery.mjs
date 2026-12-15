import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { contextualScore, readMatchingImages } from '../apps/core/dist/modules/matching/matching-context.js';
import { configuredSemanticMatcher } from '../apps/core/dist/modules/matching/siglip.js';
import { maskText } from '../apps/core/dist/modules/posts/draft-policy.js';

const { values } = parseArgs({ options: {
  lost: { type: 'string' },
  'found-split': { type: 'string' },
  'fixture-gallery': { type: 'boolean' },
  'fixture-image': { type: 'boolean' },
  top: { type: 'string', default: '10' },
  live: { type: 'boolean' },
} });
const top = Number(values.top);
if (!Number.isSafeInteger(top) || top < 1) throw new Error('--top must be a positive integer');

const matcher = configuredSemanticMatcher();
if (!matcher) throw new Error('Set LF_MATCHING_ORIGIN and LF_MATCHING_TOKEN to use an existing SigLIP 2 service');

function readRows(path) {
  return readFileSync(path, 'utf8').split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
}

const source = '.local/matching_v1';
const cases = readRows(new URL('./lost_found_10_test_cases.jsonl', import.meta.url));
const testCase = cases.find(row => row.query.report_id === values.lost);
const fixtureGallery = values['fixture-gallery'];
if (fixtureGallery && values['found-split']) throw new Error('Use --fixture-gallery or --found-split');
const lost = fixtureGallery
  ? testCase?.query
  : readRows(resolve(source, 'lost_reports.jsonl')).find(post => post.report_id === values.lost);
if (!lost) throw new Error(`Lost report not found: ${values.lost}`);
if (values['fixture-image'] && !testCase) throw new Error('This Lost report has no score fixture');

const split = fixtureGallery ? 'JSONL fixture' : values['found-split'] || lost.split;
const gallery = fixtureGallery
  ? [...new Map(cases.flatMap(row => [...row.positive_examples, row.negative_example])
    .map(post => [post.report_id, post])).values()]
  : readRows(resolve(source, 'found_reports.jsonl')).filter(post => split === 'all' || post.split === split);
if (!gallery.length) throw new Error(`Found gallery is empty for split: ${split}`);
const labels = fixtureGallery ? testCase.expected
  : readRows(resolve(source, 'retrieval_queries.jsonl')).find(row => row.query_id === lost.report_id);
const relevant = new Set(labels?.relevant_found_report_ids);
const titles = new Map(testCase
  ? [testCase.query, ...testCase.positive_examples, testCase.negative_example].map(post => [post.report_id, post.title])
  : []);

const imageRoot = resolve(process.env.LF_MATCHING_TEST_IMAGE_ROOT || '.local/siglip2/data');
const storage = { readAvatar: async key => readFile(resolve(imageRoot, key)) };
const lostPhotos = values['fixture-image'] ? testCase.score_fixture.query.images : lost.images;
const lostImages = await readMatchingImages(new Map([[lost.report_id, { photoKeys: lostPhotos }]]), storage);
if (lostPhotos.length > 0 && !lostImages.has(lost.report_id)) {
  throw new Error(`No readable image for ${lost.report_id} in ${imageRoot}`);
}

function matchingInput(post, images) {
  return {
    title: maskText(post.title || titles.get(post.report_id) || post.description),
    description: maskText(post.description),
    imageBase64: images.get(post.report_id),
  };
}

const query = matchingInput(lost, lostImages);
const ranked = [];
const batchSize = 24;
console.log(`${lost.report_id} vs ${gallery.length} Found reports (${split}). Scoring uses photos and text.`);
for (let start = 0; start < gallery.length; start += batchSize) {
  const batch = gallery.slice(start, start + batchSize);
  const images = await readMatchingImages(new Map(batch.map(post => [post.report_id, { photoKeys: post.images }])), storage);
  const inputs = batch.map(post => ({ postId: post.report_id, ...matchingInput(post, images) }));
  const scores = await matcher.rank(query, inputs);
  const expectedIds = new Set(batch.map(post => post.report_id));
  if (scores.length !== batch.length || scores.some(item => !expectedIds.delete(item.candidatePostId))) {
    throw new Error(`Invalid SigLIP 2 scores for gallery batch starting at ${start}`);
  }
  for (const item of scores) {
    const score = contextualScore(item);
    if (score !== undefined) {
      if (!Number.isFinite(score)) throw new Error(`Invalid score for ${item.candidatePostId}`);
      ranked.push({ candidate: item.candidatePostId, score });
    }
  }
  const checked = start + batch.length;
  if (gallery.length > 240 && checked % 240 === 0) {
    console.log(`Processed ${checked}/${gallery.length} Found reports.`);
  }
}

ranked.sort((left, right) => right.score - left.score || left.candidate.localeCompare(right.candidate));
const rows = ranked.map(({ candidate, score }, index) => ({
  rank: index + 1, candidate, score: Number(score.toFixed(8)), labeledRelevant: relevant.has(candidate),
}));
console.table(rows.slice(0, top));
console.log(`Scored ${rows.length}/${gallery.length}; excluded ${gallery.length - rows.length} without an image signal.`);
if (labels) {
  console.table([...relevant].map(candidate => ({
    candidate, rank: rows.find(row => row.candidate === candidate)?.rank ?? null,
  })));
}
