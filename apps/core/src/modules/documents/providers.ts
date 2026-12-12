/** Internal service adapters. URLs and tokens are server configuration, never client input. */
import { documentDetailLimits } from '@lost-found/post-rules/categories';
export const documentPolicyVersion = 'document-redaction-v1';
export type OcrDocument = { id: string; full_text: string; latin_full_text?: string; uncertain?: boolean };
export type DocumentAnalysis = {
  policyVersion: string;
  metadata: { documents: OcrDocument[]; review_reasons: string[]; blocking_reasons: string[];
    publication_status: string; [key: string]: unknown };
  redactedImageBase64: string;
};
export interface DocumentProcessor { analyse(bytes: Buffer): Promise<DocumentAnalysis> }
export type Profile = { fields: Record<string, string>; [key: string]: unknown };
export type MatchPost = { postId: string; type: 'lost' | 'found'; categoryId: string; profiles: Profile[] };
export type MatchResult = { otherPostId: string; score: number; evidenceLevel: 'weak' | 'moderate' | 'strong';
  matchedFields: string[]; conflictingFields: string[]; matcherVersion: string };
export interface DocumentMatcher {
  profiles(input: { categoryId: string; title: string; description: string;
    documentDetails: Record<string, string>; documents: OcrDocument[] }): Promise<{ profiles: Profile[]; state: 'ready' | 'insufficientData' }>;
  rank(query: MatchPost, candidates: MatchPost[]): Promise<{ items: MatchResult[] }>;
}

function serviceOrigin(name: string) {
  const value = process.env[name];
  if (!value) return undefined;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href !== url.origin + '/') {
    throw new Error(name + ' must be a service origin');
  }
  return url.origin;
}

async function call(origin: string, path: string, body: BodyInit, json = false): Promise<unknown> {
  const token = process.env.LF_INTERNAL_SERVICE_TOKEN;
  if (!token || token.length < 32) throw new Error('Internal service token is missing');
  const response = await fetch(origin + path, { method: 'POST', body, redirect: 'error',
    signal: AbortSignal.timeout(80_000), headers: { Authorization: 'Bearer ' + token,
      'Content-Type': json ? 'application/json' : 'application/octet-stream' } });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('Internal document service unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > 32_000_000) { await reader.cancel(); throw new Error('Internal response too large'); }
      chunks.push(item.value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

export function configuredDocumentProcessor(): DocumentProcessor | undefined {
  const origin = serviceOrigin('LF_DOCUMENT_SERVICE_URL');
  if (!origin) return;
  return { async analyse(bytes) {
    const result = await call(origin, '/v1/analyses', new Uint8Array(bytes)) as DocumentAnalysis;
    if (result.policyVersion !== documentPolicyVersion || typeof result.redactedImageBase64 !== 'string' ||
        !Array.isArray(result.metadata?.documents) || !Array.isArray(result.metadata?.blocking_reasons) ||
        !Array.isArray(result.metadata?.review_reasons) || !['blocked', 'needs_review'].includes(result.metadata.publication_status)) throw new Error('Invalid document service response');
    return result;
  } };
}

export function configuredDocumentMatcher(): DocumentMatcher | undefined {
  const origin = serviceOrigin('LF_MATCHING_SERVICE_URL');
  if (!origin) return;
  return {
    async profiles(input) {
      const result = await call(origin, '/v1/profiles', JSON.stringify(input), true) as { profiles: Profile[]; state: 'ready' | 'insufficientData' };
      if (!Array.isArray(result.profiles) || result.profiles.length > 30 ||
          !['ready', 'insufficientData'].includes(result.state) || result.profiles.some(p => !p.fields ||
            Object.keys(p.fields).length > 8 || Object.entries(p.fields).some(([key, v]) => key === 'text' ||
              !Object.hasOwn(documentDetailLimits, key) || typeof v !== 'string' || v.length > 160))) throw new Error('Invalid profiles');
      return result;
    },
    async rank(query, candidates) {
      const result = await call(origin, '/v1/rank', JSON.stringify({ query, candidates }), true) as { items: MatchResult[] };
      const ids = new Set(candidates.map(c => c.postId));
      if (!Array.isArray(result.items) || result.items.length > candidates.length ||
          result.items.some(r => !ids.has(r.otherPostId) || !Number.isFinite(r.score) || r.score < 0 || r.score > 100 ||
            !['weak', 'moderate', 'strong'].includes(r.evidenceLevel) || !Array.isArray(r.matchedFields) ||
            !Array.isArray(r.conflictingFields) || [...r.matchedFields, ...r.conflictingFields].some(field =>
              typeof field !== 'string' || field === 'text' || !Object.hasOwn(documentDetailLimits, field)) ||
            typeof r.matcherVersion !== 'string' || r.matcherVersion.length > 100)) throw new Error('Invalid ranking');
      return result;
    },
  };
}
