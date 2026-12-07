import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { join } from 'node:path';

const directory = process.argv[2];
const ca = readFileSync('.local/tls/gateway-ca.crt');
const armed = join(directory, 'drop-response');
const dropped = join(directory, 'response-dropped');
const gateway = new URL(process.env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443');
if (gateway.origin !== gateway.href.slice(0, -1) || gateway.hostname !== '127.0.0.1' || gateway.protocol !== 'https:') {
  throw new Error('Expected the disposable loopback HTTPS gateway');
}

createServer({ key: readFileSync('.local/tls/localhost.key'), cert: readFileSync('.local/tls/localhost.crt') }, (incoming, outgoing) => {
  const upstream = request({
    hostname: gateway.hostname, port: gateway.port || 443, ca, path: incoming.url, method: incoming.method,
    headers: { ...incoming.headers, host: gateway.host },
  }, response => {
    let shouldDrop = false;
    if (incoming.method === 'POST' && response.statusCode === 200 && /\/(decisions|return-confirmations)$/.test(incoming.url)) {
      try {
        shouldDrop = readFileSync(armed, 'utf8').trim() === incoming.url;
        if (shouldDrop) unlinkSync(armed);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (shouldDrop) {
      response.on('end', () => {
        writeFileSync(dropped, 'Committed Core response dropped\n');
        outgoing.destroy();
      });
      response.resume();
      return;
    }
    outgoing.writeHead(response.statusCode, response.headers);
    response.pipe(outgoing);
  });
  upstream.setTimeout(20_000, () => upstream.destroy());
  upstream.on('error', () => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  incoming.pipe(upstream);
}).listen(8445, '127.0.0.1');
