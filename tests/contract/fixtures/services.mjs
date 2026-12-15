import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
const secret = process.env.LF_CONTRACT_SECRET;
if (!secret || secret.length < 32)
    throw new Error('Missing isolated contract fixture secret');
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const messages = [], deliveries = new Map();
let control = { semantic: 'ok', ocr: 'ok', documents: 1 };
const spy = { semantic: [], profiles: [], documentRanks: [] };
export const image = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGNI75pHU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULACcjPFvOO+DMAAAAAElFTkSuQmCC';
const send = (res, status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
};
async function handler(req, res) {
    try {
        const path = new URL(req.url, 'http://fixture').pathname;
        if (path === '/health' || path === '/ready')
            return send(res, 200, { status: 'ready' });
        if (path === '/google/certs')
            return send(res, control.google === 'unavailable' ? 503 : 200, { contract: publicKey.export({ type: 'spki', format: 'pem' }) });
        if (path === '/emails') {
            if (req.headers.authorization !== 'Bearer re_test_fixture')
                return send(res, 401, {});
        }
        else if (req.headers.authorization !== `Bearer ${secret}`)
            return send(res, 401, { error: 'invalid_service_token' });
        if (path === '/messages')
            return send(res, 200, { messages });
        if (path === '/spy')
            return send(res, 200, spy);
        const chunks = [];
        let size = 0;
        for await (const part of req) {
            size += part.length;
            if (size > 11000000)
                return send(res, 413, {});
            chunks.push(part);
        }
        const bytes = Buffer.concat(chunks);
        const body = req.headers['content-type']?.includes('json') && bytes.length ? JSON.parse(bytes) : {};
        if (path === '/control') {
            control = { ...control, ...body };
            return send(res, 200, { ok: true });
        }
        if (path === '/emails') {
            const key = req.headers['idempotency-key'];
            if (!deliveries.has(key)) {
                const id = randomUUID();
                deliveries.set(key, id);
                messages.push({ id, ...body });
            }
            return send(res, 200, { id: deliveries.get(key) });
        }
        if (path === '/google/token') {
            const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'contract' })).toString('base64url');
            const payload = Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: body.audience ?? 'contract-google-client',
                sub: body.subject ?? 'contract-google-user', email: body.email ?? 'contract.google@gmail.com', email_verified: true,
                nonce: body.nonce, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + (body.lifetime ?? 3600) })).toString('base64url');
            const signed = `${header}.${payload}`;
            return send(res, 200, { token: `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}` });
        }
        if (path === '/rank') {
            spy.semantic.push({ mode: control.semantic, query: body.query, candidates: body.candidates });
            if (control.semantic === 'unavailable')
                return send(res, 503, { error: 'matcher_busy' });
            if (control.semantic === 'timeout') {
                const timer = setTimeout(() => send(res, 503, {}), 55000);
                res.on('close', () => clearTimeout(timer));
                return;
            }
            if (control.semantic === 'malformed')
                return send(res, 200, { items: null });
            const items = body.candidates.map((p, i) => ({ candidatePostId: p.postId, score: control.semantic === 'low' ? 0.1 : 0.99 - i * 0.001 }));
            if (control.semantic === 'unknown-id')
                items[0].candidatePostId = 'not-a-requested-candidate';
            if (control.semantic === 'duplicate')
                items.push(items[0]);
            if (control.semantic === 'invalid-score')
                items[0].score = 2;
            return send(res, 200, { items });
        }
        if (path === '/v1/analyses') {
            if (control.ocr === 'unavailable')
                return send(res, 503, {});
            return send(res, 200, { policyVersion: control.ocr === 'wrong-policy' ? 'wrong-policy' : 'document-redaction-v2',
                metadata: { documents: Array.from({ length: control.documents }, (_, i) => ({ id: `card-${i}`, full_text: 'Ho ten: Contract Person\nLop: IT2\nMa so: 010203040506', uncertain: false })),
                    review_reasons: [], blocking_reasons: control.ocr === 'blocked' ? ['unreadable_document'] : [],
                    publication_status: control.ocr === 'blocked' ? 'blocked' : 'needs_review' }, redactedImageBase64: image });
        }
        if (path === '/v1/profiles') {
            spy.profiles.push({ mode: control.profiles, postType: body.type, documents: body.documents });
            if (control.profiles === 'missing-found' && body.documents?.length) return send(res, 200, {matcherVersion:'document-fuzzy-v2',state:'insufficientData',profiles:[]});
            const fields = Object.fromEntries(Object.entries(body.documentDetails ?? {}).filter(([key, value]) => key !== 'text' && value));
            if (!Object.keys(fields).length && body.documents?.length)
                Object.assign(fields, { holderName: 'Contract Person', classCode: 'IT2' });
            return send(res, 200, { matcherVersion: 'document-fuzzy-v2', state: Object.keys(fields).length ? 'ready' : 'insufficientData',
                profiles: Object.keys(fields).length ? [{ fields, categoryId: body.categoryId }] : [] });
        }
        if (path === '/v1/rank') {
            spy.documentRanks.push({query:body.query,candidates:body.candidates});
            const hasName = p => p.profiles.some(x => x.fields?.holderName);
            body.candidates = hasName(body.query) ? body.candidates.filter(hasName) : [];
            return send(res, 200, { matcherVersion: 'document-fuzzy-v2', items: body.candidates.map(p => ({
                    otherPostId: p.postId, score: 97, evidenceLevel: 'strong', matchedFields: ['holderName'], conflictingFields: [], matcherVersion: 'document-fuzzy-v2',
                })) });
        }
        return send(res, 404, { error: 'not_found' });
    }
    catch {
        return send(res, 400, { error: 'invalid_fixture_request' });
    }
}
createServer(handler).listen(8025, '0.0.0.0');
createTlsServer({ cert: readFileSync('/keys/cert.pem'), key: readFileSync('/keys/key.pem') }, handler).listen(8775, '0.0.0.0');
