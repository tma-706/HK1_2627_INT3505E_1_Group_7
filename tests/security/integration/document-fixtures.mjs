// Only preloaded for the disposable CI database. No network fallback.
import { createRequire } from 'node:module';
import { documentMatcherVersion as matcherVersion, documentPolicyVersion as policyVersion } from '../../../apps/core/dist/modules/documents/providers.js';
const sharp = createRequire(new URL('../../../apps/core/package.json', import.meta.url))('sharp');
const png = await sharp({create:{width:1100,height:650,channels:3,background:'black'}}).png().toBuffer();
Object.assign(process.env, {
  LF_DOCUMENT_SERVICE_URL: 'https://redaction.test',
  LF_MATCHING_SERVICE_URL: 'https://matching.test',
  LF_INTERNAL_SERVICE_TOKEN: 'x'.repeat(40),
});
globalThis.fetch = async (url, options) => {
  if (url === 'https://redaction.test/v1/analyses') {
    const full_text = 'NGUYEN VAN AN IT2 22010001';
    return Response.json({policyVersion, redactedImageBase64: png.toString('base64'),
      metadata: {full_text, documents:[{id:'card', full_text}], review_reasons:[],
        blocking_reasons:[], publication_status:'needs_review'}});
  }
  const input = JSON.parse(options.body);
  if (url === 'https://matching.test/v1/profiles') {
    const fields = input.documents.length ? {holderName:'Nguyễn Văn An',classCode:'IT2'} : input.documentDetails;
    return Response.json({matcherVersion, state:'ready', profiles:[{fields,categoryId:input.categoryId}]});
  }
  if (url === 'https://matching.test/v1/rank') {
    return Response.json({matcherVersion, items:input.candidates.map(c => ({
      otherPostId:c.postId, score:95, evidenceLevel:'strong', matchedFields:['holderName','classCode'],
      conflictingFields:[], matcherVersion,
    }))});
  }
  throw Error('Unexpected fixture request');
};
