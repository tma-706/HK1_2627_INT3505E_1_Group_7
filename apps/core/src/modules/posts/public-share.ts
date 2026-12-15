import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance, RouteHandlerMethod } from 'fastify';

const shareRoot = '/share/posts';
const scriptPath = '/share/assets/post.js';

export function publicSharePath(postId: string) {
  return `${shareRoot}/${encodeURIComponent(postId)}`;
}

const styles = `
  :root { color-scheme: light; font: 100% system-ui, sans-serif; background: #fbf8f7; color: #291e2c; }
  body { margin: 0; }
  main { box-sizing: border-box; width: min(100%, 34rem); margin: 0 auto; padding: 1.5rem 1.125rem; }
  h1 { font-size: 1.25rem; margin: 0 0 1rem; }
  article { display: grid; gap: 0.875rem; border: 1px solid #e9dfe5; border-radius: 1.5rem;
    padding: 1.25rem; background: #fff; overflow-wrap: anywhere; }
  h2 { font-size: 1.75rem; line-height: 1.2; margin: 0; }
  p { margin: 0; line-height: 1.5; }
  #status { color: #695c68; }
  #place { color: #92294c; font-weight: 700; }
  img { display: block; width: 100%; max-height: 24rem; object-fit: contain;
    border-radius: 1rem; background: #f4ebef; }
  button { min-height: 3rem; padding: 0.5rem 1rem; margin-top: 0.75rem; border: 0;
    border-radius: 1rem; background: #92294c; color: #fff; font: inherit; font-weight: 700; }
  :focus-visible { outline: 2px solid #92294c; outline-offset: 3px; }
  [hidden] { display: none; }
`;

const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Chi tiết bài · Campus Lost &amp; Found</title>
  <style>${styles}</style>
  <script type="module" src="${scriptPath}"></script>
</head>
<body>
  <main>
    <h1>Chi tiết bài</h1>
    <p id="status" role="status">Đang mở bài…</p>
    <button id="retry" type="button" hidden>Tải lại bài</button>
    <article id="post" aria-labelledby="title" hidden>
      <h2 id="title"></h2>
      <img id="photo" alt="Ảnh vật phẩm nhặt được" hidden>
      <p id="place"></p>
      <time id="occurred"></time>
    </article>
    <noscript><p>Cần bật JavaScript để mở bài.</p></noscript>
  </main>
</body>
</html>`;

const styleHash = createHash('sha256').update(styles).digest('base64');
const csp = `default-src 'none'; script-src 'self'; style-src 'sha256-${styleHash}'; connect-src 'self'; img-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`;

export function registerPublicShare(app: FastifyInstance) {
  const script = readFileSync(new URL('./public-share-browser.js', import.meta.url));
  app.get(scriptPath, async (_request, reply) => {
    return reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
      .type('text/javascript; charset=utf-8').send(script);
  });

  const sendPage: RouteHandlerMethod = async (_request, reply) => {
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Security-Policy', csp)
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Content-Type-Options', 'nosniff')
      .type('text/html; charset=utf-8').send(html);
  };
  // The browser also handles missing or malformed path segments or IDs.
  app.get(shareRoot, sendPage);
  app.get(`${shareRoot}/*`, sendPage);
}
