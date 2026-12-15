import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';

// Test-only identity provider. The signing key never leaves this isolated container.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

const messages = new Map();
const received = new Map();

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://mailbox');
  const send = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
  };

  if (request.method === 'GET' && url.pathname === '/test/certs') {
    return send(200, { fixture: publicKey.export({ type: 'spki', format: 'pem' }) });
  }
  if (request.method === 'POST' && url.pathname === '/test/identity') {
    const nonce = url.searchParams.get('nonce');
    const sub = url.searchParams.get('sub');
    if (!/^[a-zA-Z0-9_-]{43}$/.test(nonce) || !/^[0-9a-f-]{36}$/.test(sub)) return send(400, {});
    const iat = Math.floor(Date.now() / 1000);
    const payload = encode({ iss: 'https://accounts.google.com', aud: 'local-perf-only', sub, nonce,
      email: sub + '@example.test', hd: 'example.test', email_verified: true, iat, exp: iat + 120 });
    const input = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + payload;
    return send(200, { idToken: input + '.' + sign('sha256', Buffer.from(input), privateKey).toString('base64url') });
  }

  if (request.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

  if (request.method === 'POST' && url.pathname === '/emails') {
    const key = request.headers['idempotency-key'];
    if (request.headers.authorization !== 'Bearer re_test_fixture' || typeof key !== 'string') {
      return send(401, { error: 'Invalid fixture credentials' });
    }
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 65536) return send(413, { error: 'Fixture message too large' });
      }
      const { to, subject, text } = JSON.parse(body);
      if (!Array.isArray(to) || !to.length || !to.every(email => typeof email === 'string')
        || typeof subject !== 'string' || typeof text !== 'string') {
        return send(400, { error: 'Invalid fixture message' });
      }
      const known = received.get(key);
      if (known) return send(200, { id: known });
      const id = randomUUID();
      received.set(key, id);
      messages.set(id, { ID: id, To: to.map(Address => ({ Address })), Subject: subject, Text: text });
      return send(200, { id });
    } catch {
      return send(400, { error: 'Invalid fixture message' });
    }
  }

  // The test runners read delivery evidence through this interface.
  const search = url.pathname === '/api/v1/search';
  if (request.method === 'GET' && (url.pathname === '/api/v1/messages' || search)) {
    const requestedLimit = Number(url.searchParams.get('limit') || 50);
    const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 50;
    const recipient = url.searchParams.get('query')?.match(/^to:(.+)$/)?.[1];
    const matching = [...messages.values()].filter(message => !search || message.To.some(to => to.Address === recipient));
    const summaries = matching.slice(-limit).reverse().map(({ ID, To, Subject }) => ({ ID, To, Subject }));
    return send(200, { messages: summaries });
  }
  if (request.method === 'GET' && url.pathname.startsWith('/api/v1/message/')) {
    const message = messages.get(url.pathname.slice('/api/v1/message/'.length));
    if (message) return send(200, message);
  }
  return send(404, { error: 'Fixture route not found' });
}).listen(8025, '0.0.0.0');
