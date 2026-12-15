// Only exercise the Core pipeline. No OCR or matching model runs here.
import { createServer } from 'node:http';

createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/analyses' ||
      req.headers.authorization !== 'Bearer ' + process.env.LF_INTERNAL_SERVICE_TOKEN) {
    return res.writeHead(403).end();
  }
  for await (const chunk of req) { /* consume the upload */ }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    policyVersion: 'document-redaction-v2',
    redactedImageBase64: 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGNYpeFBU8QwasGoBaMWjFowasGoBaMWjFowNCwAALiQTi7SCvWqAAAAAElFTkSuQmCC',
    metadata: { documents: [], blocking_reasons: [], review_reasons: [], publication_status: 'needs_review' },
  }));
}).listen(8010);
