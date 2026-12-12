const status = document.querySelector<HTMLParagraphElement>('#status')!;
const retry = document.querySelector<HTMLButtonElement>('#retry')!;
const article = document.querySelector<HTMLElement>('#post')!;
const title = document.querySelector<HTMLHeadingElement>('#title')!;
const photo = document.querySelector<HTMLImageElement>('#photo')!;
const place = document.querySelector<HTMLParagraphElement>('#place')!;
const occurred = document.querySelector<HTMLTimeElement>('#occurred')!;

const areaNames = new Map([
  ['vnu-xuan-thuy', 'VNU Xuân Thủy'],
  ['library', 'Thư viện'],
  ['gym', 'Nhà thi đấu'],
]);
const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
});

let current: AbortController | undefined;
let photoObjectUrl: string | undefined;

function message(text: string, canRetry = false) {
  status.hidden = false;
  status.textContent = text;
  retry.hidden = !canRetry;
}

function clearArticle() {
  article.hidden = true;
  title.textContent = '';
  place.textContent = '';
  occurred.textContent = '';
  occurred.removeAttribute('datetime');
  photo.hidden = true;
  photo.removeAttribute('src');
  if (photoObjectUrl) URL.revokeObjectURL(photoObjectUrl);
  photoObjectUrl = undefined;
}

function readPostPath() {
  const match = /^\/share\/posts\/([^/]+)$/.exec(location.pathname);
  if (!match) return;
  try {
    const id = decodeURIComponent(match[1]);
    if (id === '.' || id === '..' || /[\/\\\x00-\x1f\x7f]/.test(id)) return;
    return { id, path: `/api/v1/posts/${encodeURIComponent(id)}` };
  } catch {
    return;
  }
}

type PublicShareData = {
  postId: string;
  type: string;
  status: string;
  visibility: string;
  title: string;
  areaId: string;
  publicLocationLabel?: string;
  occurredAt: string;
  photos: { imageId: string; url: string }[];
};

function request(path: string, controller: AbortController, accept: string) {
  return fetch(path, {
    cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: controller.signal, headers: { Accept: accept },
  });
}

async function readPhoto(path: string, first: PublicShareData['photos'][number] | undefined,
    controller: AbortController) {
  if (!first?.imageId || typeof first.url !== 'string') return;
  const photoPath = `${path}/photos/${encodeURIComponent(first.imageId)}`;
  if (first.url !== location.origin + photoPath) return;
  const response = await request(photoPath, controller, 'image/webp');
  if (response.status === 404) return 'missing';
  if (response.ok && response.headers.get('content-type') === 'image/webp') return response.blob();
}

function showPost(post: PublicShareData, date: Date) {
  const area = areaNames.get(post.areaId) ?? 'Khu vực cũ';
  title.textContent = post.title;
  place.textContent = post.publicLocationLabel ? `${post.publicLocationLabel} · ${area}`
    : (post.areaId === 'library' || post.areaId === 'gym') ? `${area} · VNU Xuân Thủy` : area;
  occurred.textContent = `${timeFormat.format(date)} · ${dateFormat.format(date)}`;
  occurred.dateTime = post.occurredAt;
  status.hidden = true;
  article.hidden = false;
}

async function openPost(photoAttempts = 2) {
  current?.abort();
  const controller = new AbortController();
  current = controller;
  clearArticle();
  message('Đang mở bài…');

  const resource = readPostPath();
  if (!resource) {
    message('Liên kết không hợp lệ.');
    return;
  }

  // The deadline applies to the HTTP and body reads, including the optional image.
  const timer = setTimeout(() => {
    controller.abort();
    if (current === controller && article.hidden) message('Chưa mở được bài.', true);
  }, 12_000);
  try {
    const response = await request(resource.path, controller, 'application/json');
    if (controller.signal.aborted) return;
    if (response.status === 404) return message('Bài không còn khả dụng.');
    if (response.status === 400) return message('Liên kết không hợp lệ.');
    if (response.status !== 200) return message('Chưa mở được bài.', true);

    const post: PublicShareData = await response.json();
    if (controller.signal.aborted) return;
    const date = new Date(post?.occurredAt);
    if (post?.postId !== resource.id || post.type !== 'found' || post.status !== 'open'
      || post.visibility !== 'visible' || typeof post.title !== 'string' || typeof post.areaId !== 'string'
      || !Number.isFinite(date.getTime()) || !Array.isArray(post.photos)) {
      return message('Chưa mở được bài.', true);
    }
    showPost(post, date);
    if (photoAttempts === 0) return;

    const image = await readPhoto(resource.path, post.photos[0], controller).catch(() => undefined);
    if (controller.signal.aborted) return;
    if (image === 'missing') {
      // Recheck visibility on every photo 404. Fall back to text after two misses.
      void openPost(photoAttempts - 1);
    } else if (image instanceof Blob) {
      photoObjectUrl = URL.createObjectURL(image);
      photo.src = photoObjectUrl;
      photo.hidden = false;
    }
  } catch {
    if (!controller.signal.aborted) message('Chưa mở được bài.', true);
  } finally {
    clearTimeout(timer);
  }
}

photo.addEventListener('error', () => { photo.hidden = true; });
retry.addEventListener('click', () => { void openPost(); });
window.addEventListener('pagehide', () => {
  current?.abort();
  clearArticle();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) void openPost();
});
void openPost();

export {};
