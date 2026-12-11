import { createServer, type RequestListener } from 'node:http';

const unavailable = JSON.stringify({
  type: 'urn:campus-lost-found:problem:service-unavailable',
  title: 'Dịch vụ hoặc phụ thuộc tạm thời không khả dụng.',
  status: 503,
  code: 'SERVICE_UNAVAILABLE',
});
const ready = JSON.stringify({ status: 'maintenance' });

export function startMaintenance(port: number) {
  const respond: RequestListener = (request, response) => {
    const healthy = request.url === '/ready' && (request.method === 'GET' || request.method === 'HEAD');
    response.writeHead(healthy ? 200 : 503, {
      'Cache-Control': 'no-store',
      'Content-Type': healthy ? 'application/json' : 'application/problem+json',
    });
    response.end(request.method === 'HEAD' ? undefined : healthy ? ready : unavailable);
  };

  const server = createServer(respond);
  server.on('checkContinue', respond);
  server.on('checkExpectation', respond);
  server.on('connect', (_request, socket) => {
    // Node emits CONNECT separately from ordinary requests. Reject it without opening a tunnel.
    socket.end([
      'HTTP/1.1 503 Service Unavailable',
      'Cache-Control: no-store',
      'Content-Type: application/problem+json',
      `Content-Length: ${Buffer.byteLength(unavailable)}`,
      'Connection: close',
      '', unavailable,
    ].join('\r\n'));
  });
  process.once('SIGTERM', () => server.close());
  process.once('SIGINT', () => server.close());
  server.listen(port, '0.0.0.0');
}
