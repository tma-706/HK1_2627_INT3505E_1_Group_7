import type { FastifyRequest } from 'fastify';
import type { IdentityService } from '../identity/service.js';
import { sessionHandler, withRequestSession } from '../session-http.js';
import type { SessionContext } from '../session-context.js';
import { OperationError } from '../operation-error.js';
import { draftText } from './draft-policy.js';
import type { PostStorage } from './post-photos.js';

const templates = [
  'Đồ vật có vết xước hay dấu mòn riêng ở vị trí nào?',
  'Ở mặt trong hoặc mặt dưới có dấu hiệu nào dễ nhận ra?',
  'Có bộ phận nào từng được sửa hoặc thay thế không? Hãy mô tả.',
];

type SuggestionInput = { description: string; images: Buffer[] };
export type QuestionProvider = (input: SuggestionInput, signal: AbortSignal) => Promise<readonly string[]>;
export type SuggestionSnapshot = { revision: string; input: { description: string; renditionKeys: string[] } | null };

async function generate(input: NonNullable<SuggestionSnapshot['input']>, provider: QuestionProvider,
  storage?: Pick<PostStorage, 'readAvatar'>) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 2500);
  const signal = controller.signal;
  try {
    const fallback = new Promise<string[]>(resolve => signal.addEventListener('abort', () => resolve([]), { once: true }));
    const candidates = async () => {
      const images = await Promise.all(input.renditionKeys.map(key => storage?.readAvatar(key)));
      if (signal.aborted || images.some(image => !image)) return [];
      const results = await provider({ description: input.description, images: images.filter(image => image != null) }, signal);
      return [...new Set(results.filter(candidate => draftText(candidate, 1, 200)))].slice(0, 5);
    };
    return await Promise.race([fallback, candidates()]);
  } catch {
    return [];
  } finally {
    clearTimeout(deadline);
  }
}

export function verificationSuggestions(identity: IdentityService, load: (
  request: FastifyRequest, context: SessionContext, recheck: boolean,
) => Promise<SuggestionSnapshot>, provider?: QuestionProvider, storage?: Pick<PostStorage, 'readAvatar'>) {
  return sessionHandler(identity, false, async (request, context) => ({
    body: await load(request, context, false),
  }), async (request, snapshot) => {
    const proposed = provider && snapshot.input ? await generate(snapshot.input, provider, storage) : [];
    await withRequestSession(identity, request, false, async (_request, context) => {
      const current = await load(request, context, true);
      if (current.revision !== snapshot.revision) throw new OperationError(409);
    });
    return { body: proposed.length >= 3
      ? { source: 'ai', questions: proposed }
      : { source: 'categoryTemplate', questions: templates } };
  });
}
