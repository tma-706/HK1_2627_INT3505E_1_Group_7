/** Internal service adapters. URLs and tokens are server configuration, never client input. */
import { documentDetailLimits, isDocumentCategory } from '@lost-found/post-rules/categories';
import { InternalDocumentServiceError } from './diagnostics.js';
export const documentPolicyVersion = 'document-redaction-v2';
export const documentMatcherVersion = 'document-fuzzy-v2';
export type OcrDocument = { id: string; imageId?: string; full_text: string; latin_full_text?: string;
  uncertain?: boolean; uncertain_texts?: string[] };
export type DocumentAnalysis = {
  policyVersion: string;
  metadata: { documents: OcrDocument[]; review_reasons: string[]; blocking_reasons: string[];
    publication_status: string; [key: string]: unknown };
  redactedImageBase64: string;
};
export interface DocumentProcessor { analyse(bytes: Buffer): Promise<DocumentAnalysis> }
export type Profile = { fields: Record<string, string>; uncertainFields?: string[];
  uncertaintyUnknown?: boolean; [key: string]: unknown };
export type MatchPost = { postId: string; type: 'lost' | 'found'; categoryId: string; profiles: Profile[] };
export type MatchResult = { otherPostId: string; score: number; evidenceLevel: 'weak' | 'moderate' | 'strong';
  matchedFields: string[]; conflictingFields: string[]; matcherVersion: string };
export interface DocumentMatcher {
  profiles(input: { categoryId: string; title: string; description: string;
    documentDetails: Record<string, string>; documents: OcrDocument[] }): Promise<{ profiles: Profile[]; state: 'ready' | 'insufficientData' }>;
  rank(query: MatchPost, candidates: MatchPost[], beforeBatch?: () => Promise<void>): Promise<{ items: MatchResult[] }>;
}

function serviceOrigin(name: string) {
  const value = process.env[name];
  if (!value) return undefined;
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal', 'redaction', 'matching'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.href !== url.origin + '/') {
    throw new Error(name + ' must be a service origin');
  }
  return url.origin;
}

async function call(origin: string, path: string, body: BodyInit, json = false): Promise<unknown> {
  const token = process.env.LF_INTERNAL_SERVICE_TOKEN;
  if (!token || token.length < 32) throw new InternalDocumentServiceError('SERVICE_AUTH_CONFIGURATION');
  let response: Response;
  try {
    response = await fetch(origin + path, { method: 'POST', body, redirect: 'error',
      signal: AbortSignal.timeout(80_000), headers: { Authorization: 'Bearer ' + token,
        'Content-Type': json ? 'application/json' : 'application/octet-stream' } });
  } catch (error) {
    const timeout = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
    throw new InternalDocumentServiceError(timeout ? 'SERVICE_TIMEOUT' : 'SERVICE_NETWORK_ERROR');
  }
  if (!response.ok || !response.body) {
    try { await response.body?.cancel(); } catch { /* preserve HTTP diagnostic */ }
    throw new InternalDocumentServiceError(!response.ok ? 'SERVICE_HTTP_ERROR' : 'SERVICE_EMPTY_RESPONSE', response.status);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > 32_000_000) { await reader.cancel().catch(() => {}); throw new InternalDocumentServiceError('SERVICE_RESPONSE_TOO_LARGE'); }
      chunks.push(item.value);
    }
  } catch (error) {
    if (error instanceof InternalDocumentServiceError) throw error;
    const timeout = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
    throw new InternalDocumentServiceError(timeout ? 'SERVICE_TIMEOUT' : 'SERVICE_RESPONSE_READ_ERROR');
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks, size).toString('utf8')); }
  catch { throw new InternalDocumentServiceError('SERVICE_INVALID_JSON'); }
}

export function configuredDocumentProcessor(): DocumentProcessor | undefined {
  const origin = serviceOrigin('LF_DOCUMENT_SERVICE_URL');
  if (!origin) return;
  return { async analyse(bytes) {
    const result = await call(origin, '/v1/analyses', new Uint8Array(bytes)) as DocumentAnalysis;
    if (!result || typeof result !== 'object' || result.policyVersion !== documentPolicyVersion || typeof result.redactedImageBase64 !== 'string' ||
        !Array.isArray(result.metadata?.documents) || result.metadata.documents.some(d =>
          !d || typeof d !== 'object' || typeof d.id !== 'string' || !d.id || typeof d.full_text !== 'string' ||
          (d.uncertain_texts !== undefined && (!Array.isArray(d.uncertain_texts) ||
            d.uncertain_texts.some(text => typeof text !== 'string')))) ||
        new Set(result.metadata.documents.map(d => d.id)).size !== result.metadata.documents.length ||
        !Array.isArray(result.metadata?.blocking_reasons) ||
        !Array.isArray(result.metadata?.review_reasons) || !['blocked', 'needs_review'].includes(result.metadata.publication_status)) throw new InternalDocumentServiceError('SERVICE_CONTRACT_ERROR');
    return result;
  } };
}

export function configuredDocumentMatcher(): DocumentMatcher | undefined {
  const origin = serviceOrigin('LF_MATCHING_SERVICE_URL');
  if (!origin) return;
  return {
    async profiles(input) {
      if (input.documents.length > 150) throw new Error('Too many document regions; split the post');
      const result = await call(origin, '/v1/profiles', JSON.stringify(input), true) as { profiles: Profile[]; state: 'ready' | 'insufficientData'; matcherVersion: string };
      if (!result || typeof result !== 'object' || result.matcherVersion !== documentMatcherVersion || !Array.isArray(result.profiles) || result.profiles.length > 151 ||
          !['ready', 'insufficientData'].includes(result.state) || result.profiles.some(p => !p || typeof p !== 'object' || !p.fields ||
            typeof p.fields !== 'object' || Array.isArray(p.fields) ||
            (p.uncertaintyUnknown !== undefined && typeof p.uncertaintyUnknown !== 'boolean') ||
            (p.uncertainFields !== undefined && (!Array.isArray(p.uncertainFields) || p.uncertainFields.length > 8 ||
              p.uncertainFields.some(key => typeof key !== 'string' || key === 'text' || !Object.hasOwn(documentDetailLimits, key)))) ||
            (p.categoryId !== undefined && (typeof p.categoryId !== 'string' || !isDocumentCategory(p.categoryId))) ||
            Object.keys(p.fields).length > 8 || Object.entries(p.fields).some(([key, v]) => key === 'text' ||
              !Object.hasOwn(documentDetailLimits, key) || typeof v !== 'string' || v.length > 160))) throw new InternalDocumentServiceError('SERVICE_CONTRACT_ERROR');
      return result;
    },
    async rank(query, candidates, beforeBatch) {
      // Bound each HTTP call, without truncating cards from a multi-image post.
      function slices(post: MatchPost): MatchPost[] {
        if (post.profiles.length > 151) throw new Error('Too many document profiles');
        const values: MatchPost[] = [];
        for (let i = 0; i < post.profiles.length; i += 31) values.push({ ...post, profiles: post.profiles.slice(i, i + 31) });
        return values;
      }
      const candidateSlices = candidates.flatMap(slices);
      const best = new Map<string, MatchResult>();
      const strength = { weak: 0, moderate: 1, strong: 2 };
      for (const part of slices(query)) for (let i = 0; i < candidateSlices.length; i += 100) {
        await beforeBatch?.();
        const batch = candidateSlices.slice(i, i + 100);
        const result = await call(origin, '/v1/rank', JSON.stringify({ query: part, candidates: batch }), true) as { items: MatchResult[]; matcherVersion: string };
        const ids = new Set(batch.map(c => c.postId));
        if (!result || typeof result !== 'object' || result.matcherVersion !== documentMatcherVersion || !Array.isArray(result.items) || result.items.length > batch.length ||
          result.items.some(r => !r || typeof r !== 'object' || !ids.has(r.otherPostId) || !Number.isFinite(r.score) || r.score < 0 || r.score > 100 ||
            !['weak', 'moderate', 'strong'].includes(r.evidenceLevel) || !Array.isArray(r.matchedFields) ||
            !Array.isArray(r.conflictingFields) || [...r.matchedFields, ...r.conflictingFields].some(field =>
              typeof field !== 'string' || field === 'text' || !Object.hasOwn(documentDetailLimits, field)) ||
            r.matcherVersion !== documentMatcherVersion)) throw new InternalDocumentServiceError('SERVICE_CONTRACT_ERROR');
        for (const item of result.items) {
          const previous = best.get(item.otherPostId);
          if (!previous || strength[item.evidenceLevel] > strength[previous.evidenceLevel] ||
            (item.evidenceLevel === previous.evidenceLevel && item.score > previous.score)) best.set(item.otherPostId, item);
        }
      }
      return { items: [...best.values()].sort((a, b) => strength[b.evidenceLevel] - strength[a.evidenceLevel] || b.score - a.score || a.otherPostId.localeCompare(b.otherPostId)) };
    },
  };
}
