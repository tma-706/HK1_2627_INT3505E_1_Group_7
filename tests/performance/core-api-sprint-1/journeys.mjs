import { createHash, randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';

const password = 'synthetic-perf-password-01';
const nextPassword = 'synthetic-perf-password-02';
const occurredAt = '2025-06-05T05:00:00Z';
const point = { latitude: 21.037, longitude: 105.782 };
const circle = { kind: 'circle', center: point, radiusM: 60 };
const question = 'Có ký hiệu nào ở mặt dưới của vật?';
const marker = 'perf-sprint-fixture';
const privateMarker = 'fixture-private-note';
const subjects = {
  verification: 'Xác thực email Campus Lost & Found',
  reset: 'Đặt lại mật khẩu Campus Lost & Found',
  security: 'Mật khẩu của bạn đã được đổi',
};
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGNYpeFBU8QwasGoBaMWjFowasGoBaMWjFowNCwAALiQTi7SCvWqAAAAAElFTkSuQmCC',
  'base64',
);
const imageDescriptor = bytes => ({
  contentType: 'image/png',
  sizeBytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
});

let largeImage;
function photoFixture() {
  if (largeImage) return largeImage;
  const width = 1600;
  const height = 1200;
  const stride = width * 3 + 1;
  const pixels = Buffer.alloc(stride * height);
  let state = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const offset = y * stride + 1 + x * 3;
      const noise = (state >>> 24) & 63;
      pixels[offset] = 40 + Math.floor(x * 150 / width) + noise;
      pixels[offset + 1] = 30 + Math.floor(y * 140 / height) + noise;
      pixels[offset + 2] = 70 + noise;
    }
  }
  function chunk(type, payload) {
    const envelope = Buffer.alloc(12 + payload.length);
    envelope.writeUInt32BE(payload.length);
    envelope.write(type, 4, 'ascii');
    payload.copy(envelope, 8);
    envelope.writeUInt32BE(crc32(envelope.subarray(4, 8 + payload.length)), 8 + payload.length);
    return envelope;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  largeImage = Buffer.concat([image.subarray(0, 8), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
  return largeImage;
}

export class CaseError extends Error {}

export function check(condition, reason = 'unexpected_response_data') {
  if (!condition) throw new CaseError(reason);
}

export const unmeasured = (_metric, action) => action();
const id = encodeURIComponent;

export function endpoints(env = process.env) {
  function origin(value, protocol) {
    const url = new URL(value);
    check(url.hostname === '127.0.0.1' && url.protocol === protocol && url.href === url.origin + '/',
      'target_must_be_an_isolated_loopback_origin');
    return url.origin;
  }
  return {
    gateway: origin(env.LF_TEST_GATEWAY_URL ?? 'https://127.0.0.1:8443', 'https:'),
    media: origin(env.LF_TEST_MEDIA_URL ?? 'https://127.0.0.1:8444', 'https:'),
    mailbox: origin(env.LF_TEST_MAILBOX_URL ?? 'http://127.0.0.1:8025', 'http:'),
  };
}

export function client(target, observe = unmeasured) {
  async function request(url, options = {}) {
    try {
      const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(5_000) });
      return { response, bytes: Buffer.from(await response.arrayBuffer()) };
    } catch (error) {
      throw new CaseError(error.name === 'TimeoutError' ? 'request_timeout' : 'transport_error');
    }
  }

  function json(bytes) {
    try {
      return bytes.length ? JSON.parse(bytes) : null;
    } catch {
      throw new CaseError('invalid_json');
    }
  }

  async function api(operation, path, expected, { method = 'GET', token, body, headers, validate } = {}) {
    return observe('http.' + operation, async () => {
      const { response, bytes } = await request(target.gateway + '/api/v1/' + path, {
        method,
        headers: {
          ...headers,
          ...(token && { Authorization: 'Bearer ' + token }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      check(response.status === expected, 'http_' + response.status + '_expected_' + expected);
      const data = json(bytes);
      validate?.(data, response.headers);
      return data;
    });
  }

  async function mail(email, purpose, startedAt) {
    const messageId = await observe('outcome.' + purpose + 'EmailVisible', async () => {
      const deadline = startedAt + 15_000;
      while (performance.now() < deadline) {
        // Match this synthetic recipient and message type, even when setup and load overlap.
        const { response, bytes } = await request(target.mailbox + '/api/v1/messages?limit=100');
        check(response.ok, 'mailbox_index_error');
        const match = json(bytes)?.messages?.find(item =>
          item.Subject === subjects[purpose] && item.To?.some(to => to.Address === email));
        if (match) {
          check(performance.now() < deadline, 'email_visibility_timeout');
          return match.ID;
        }
        await delay(250);
      }
      throw new CaseError('email_visibility_timeout');
    }, startedAt);
    if (purpose === 'security') return;
    const opened = await request(target.mailbox + '/api/v1/message/' + id(messageId));
    check(opened.response.ok, 'mailbox_message_error');
    const token = json(opened.bytes)?.Text?.match(/#token=([A-Za-z0-9_-]{43})(?:\s|$)/)?.[1];
    check(token, 'email_token_missing');
    return token;
  }

  async function signup() {
    const email = 'perf-' + randomUUID() + '@example.test';
    const sent = performance.now();
    await api('registerAccount', 'accounts', 202, {
      method: 'POST', body: { email, password }, validate: receipt,
    });
    const token = await mail(email, 'verification', sent);
    await api('verifyAccountEmail', 'email-verifications', 204, { method: 'POST', body: { token } });
    return email;
  }

  function login(email, secret = password) {
    return api('createPasswordSession', 'auth/sessions', 200, {
      method: 'POST', body: { email, password: secret },
      validate: data => check(data?.accessToken && data?.accountId && data?.role === 'member'
        && data?.tokenType === 'Bearer' && Date.parse(data.expiresAt) > Date.now(), 'invalid_member_session'),
    });
  }

  async function upload({ token, draftPath, mask = false, bytes = image }) {
    const descriptor = imageDescriptor(bytes);
    const grant = await api(draftPath ? 'createDraftPhotoUpload' : 'createAuxiliaryUpload',
      draftPath ? draftPath + '/uploads' : 'me/uploads', 201, {
        token, method: 'POST', headers: { 'Idempotency-Key': randomUUID() },
        body: draftPath ? descriptor : { ...descriptor, purpose: 'avatar' },
        validate: data => check(data?.uploadId && data?.uploadUrl && data?.formFields, 'invalid_upload_grant'),
      });
    const uploadUrl = new URL(grant.uploadUrl);
    check(uploadUrl.origin === target.media && !uploadUrl.username && !uploadUrl.password, 'unexpected_media_origin');
    const form = new FormData();
    for (const [name, value] of Object.entries(grant.formFields)) form.append(name, value);
    form.append('file', new Blob([bytes], { type: descriptor.contentType }), 'fixture.png');
    const version = await observe('http.uploadObject', async () => {
      const { response } = await request(uploadUrl, { method: 'POST', body: form });
      check(response.ok, 'upload_http_' + response.status);
      return response.headers.get('x-amz-version-id');
    });
    const uploadPath = 'uploads/' + id(grant.uploadId);
    const confirmedAt = performance.now();
    await api('confirmUpload', uploadPath + '/confirmations', 202, {
      token, method: 'POST', body: version ? { objectVersion: version } : {},
      validate: data => check(data?.uploadId === grant.uploadId),
    });

    async function waitForState(expected, pending, startedAt) {
      const deadline = startedAt + 15_000;
      while (performance.now() < deadline) {
        const state = await api('getUploadStatus', uploadPath, 200, {
          token, validate: data => check(data?.uploadId === grant.uploadId
            && [expected, ...pending].includes(data.status), 'unexpected_upload_state'),
        });
        if (state.status === expected && performance.now() < deadline) return state;
        await delay(250);
      }
      throw new CaseError('upload_readiness_timeout');
    }

    const ready = await observe('outcome.uploadReady', async () => {
      if (mask) {
        await observe('outcome.imageAwaitingRedaction',
          () => waitForState('awaitingRedaction', ['processing'], confirmedAt), confirmedAt);
        const maskAt = performance.now();
        await api('setPhotoRedactionRegions', uploadPath + '/redaction-regions', 202, {
          token, method: 'PUT', body: { regions: [{ x: 0, y: 0, width: 1, height: 1 }] },
        });
        return observe('outcome.imageRedactionReady', () => waitForState('ready', ['processing'], maskAt), maskAt);
      }
      return waitForState('ready', ['processing'], confirmedAt);
    }, confirmedAt);
    return ready.uploadId;
  }

  function draft(token, type, title = marker + ' ví thử nghiệm') {
    const fields = {
      type, title, occurredAt, description: 'Một chiếc ví vải được tìm thấy ở thư viện.',
      location: type === 'found' ? { kind: 'point', point } : circle,
      ...(type === 'found' && { custody: 'heldByFinder', privateNote: privateMarker }),
    };
    return api('createPostDraft', 'post-drafts', 201, {
      token, method: 'POST', body: fields,
      validate: (data, headers) => check(data?.draftId && data.type === type
        && headers.get('location') === '/api/v1/post-drafts/' + id(data.draftId), 'invalid_draft'),
    });
  }

  function saveQuestions(operation, path, token, text = question) {
    return api(operation, path + '/verification-questions', 200, {
      token, method: 'PUT', body: { questions: [text] },
      validate: data => check(data?.questions?.length === 1 && data.questions[0].questionId
        && data.questions[0].text === text, 'invalid_questions'),
    });
  }

  async function reviewText(path, token, fields, manual) {
    const reviewPath = path + '/text-redaction-reviews';
    const review = await api('createDraftTextRedactionReview', reviewPath, 201, {
      token, method: 'POST', body: { title: fields.title, description: fields.description },
      validate: data => check(data?.reviewId),
    });
    const resource = reviewPath + '/' + id(review.reviewId);
    const descriptionPreview = 'Một chiếc ví vải được tìm thấy ở nơi đã che.';
    const latest = manual
      ? await api('setDraftManualRedaction', resource + '/manual-redaction', 200, {
        token, method: 'PUT', body: { titlePreview: fields.title, descriptionPreview },
        validate: data => check(data?.reviewId && data.mode === 'manual'),
      })
      : review;
    const read = await api('getDraftTextRedactionReview', reviewPath + '/' + id(latest.reviewId), 200, {
      token, validate: data => check(data?.reviewId === latest.reviewId && data?.publishable === true
        && (!manual || (data.mode === 'manual' && data.descriptionPreview === descriptionPreview)), 'invalid_text_preview'),
    });
    return read;
  }

  async function publish(token, type, { photos = 0, manual = false, title, photo } = {}) {
    const postDraft = await draft(token, type, title);
    const path = 'post-drafts/' + id(postDraft.draftId);
    if (type === 'found') await saveQuestions('setDraftVerificationQuestions', path, token);
    if (photos) {
      const photoUploadIds = [];
      for (let index = 0; index < photos; index++) {
        photoUploadIds.push(await upload({ token, draftPath: path, mask: type === 'found', bytes: photo }));
      }
      await api('updatePostDraft', path, 200, { token, method: 'PATCH', body: { photoUploadIds } });
    }
    const preview = type === 'found' ? await reviewText(path, token, postDraft, manual) : null;
    return api('publishPostDraft', path + '/publications', 201, {
      token, method: 'POST', body: preview ? { textReviewId: preview.reviewId } : {},
      validate: (data, headers) => check(data?.postId && data.type === type && data.status === 'open'
        && data.photos?.length === photos && headers.get('location') === '/api/v1/me/posts/' + id(data.postId),
      'invalid_publication'),
    });
  }

  function publicDetail(postId, token) {
    return api('getPublicPost', 'posts/' + id(postId), 200, {
      token,
      validate: data => check(data?.postId === postId && publicFound(data)
        && Array.isArray(data.photos) && data.author?.displayName && data.description && data.shareUrl,
      'invalid_public_detail'),
    });
  }

  function ownerDetail(token, postId, type) {
    return api('getMyPost', 'me/posts/' + id(postId), 200, {
      token, validate: data => check(data?.postId === postId && data.type === type, 'invalid_owner_detail'),
    });
  }

  function page(operation, path, query, token, validate) {
    return api(operation, path + '?' + new URLSearchParams(query), 200, {
      token, validate: data => {
        check(Array.isArray(data?.items) && (data.nextCursor === null || typeof data.nextCursor === 'string'),
          'invalid_page');
        validate(data);
      },
    });
  }

  function publicFound(data) {
    return data?.type === 'found' && data.status === 'open' && data.visibility === 'visible'
      && !['privateNote', 'verificationQuestions', 'location', 'originalText'].some(key => key in data)
      && !JSON.stringify(data).includes(privateMarker);
  }

  async function browse(search = false, token, limit = 1) {
    const query = { type: 'found', limit: String(limit), ...(search && {
      q: marker, from: '2025-06-05T00:00:00+07:00', to: '2025-06-06T00:00:00+07:00',
    }) };
    const get = (filter, pageNumber) => page('listPublicPosts.p' + pageNumber, 'posts', filter, token, data => {
      check(data.items.length === limit && data.items.every(publicFound), 'invalid_found_page');
      if (search) check(data.items.every(item => item.title.includes(marker)
        && Date.parse(item.occurredAt) === Date.parse(occurredAt)), 'search_does_not_match_keyword_and_date');
    });
    const first = await get(query, 1);
    check(first.nextCursor, 'missing_cursor');
    const second = await get({ ...query, cursor: first.nextCursor }, 2);
    const postIds = [...first.items, ...second.items].map(item => item.postId);
    check(new Set(postIds).size === postIds.length, 'duplicate_cursor_item');
    return first.items[0];
  }

  function receipt(data, headers) {
    check(data?.requestId && data.status === 'received' && Number.isFinite(Date.parse(data.receivedAt))
      && headers.get('location') === '/api/v1/email-request-status/' + id(data.requestId), 'invalid_email_receipt');
  }

  return { api, observe, signup, login, mail, upload, draft, saveQuestions, reviewText, publish, publicDetail,
    ownerDetail, page, browse, receipt, target };
}

async function ownerPage(c, token, cursor, pageNumber) {
  return c.page('listMyPosts.p' + pageNumber, 'me/posts', {
    type: 'lost', limit: '20', ...(cursor && { cursor }),
  }, token, data => {
    check(data.items.length === 20 && data.items.every(post => post.type === 'lost'), 'invalid_owner_volume_page');
  });
}

async function prepareVolume(c, token) {
  const lostCount = 1000;
  const foundCount = 400;
  const batchSize = 8;
  for (let offset = 0; offset < lostCount + foundCount; offset += batchSize) {
    const batch = Array.from({ length: batchSize }, (_, index) => {
      const current = offset + index;
      if (current < lostCount) return c.publish(token, 'lost');
      const title = current % 10 < 2 ? marker + ' ví thử nghiệm' : 'Áo khoác xanh ở sân trường';
      return c.publish(token, 'found', { title });
    });
    await Promise.all(batch);
  }

  const postIds = new Set();
  let cursor;
  for (let number = 1; number <= lostCount / 20; number++) {
    const page = await ownerPage(c, token, cursor, number);
    for (const post of page.items) {
      check(!postIds.has(post.postId), 'duplicate_owner_volume_id');
      postIds.add(post.postId);
    }
    cursor = page.nextCursor;
    check(Boolean(cursor) === (number < lostCount / 20), 'invalid_owner_volume_cursor');
  }
}

export async function prepare(c, caseIds) {
  const fixture = {};
  if (caseIds.some(name => !['uc01-register', 'uc03-reset', 'uc20-security-email'].includes(name))) {
    fixture.email = await c.signup();
    fixture.token = (await c.login(fixture.email)).accessToken;
  }
  if (caseIds.some(name => ['uc09-questions', 'uc11-feed',
    'uc12-search', 'uc12-radius', 'uc13-detail', 'uc14-share', 'publish-discover'].includes(name))) {
    fixture.found = await c.publish(fixture.token, 'found');
    await c.publish(fixture.token, 'found');
  }
  if (caseIds.some(name => ['uc08-owner', 'uc09-edit'].includes(name))) {
    fixture.lost = await c.publish(fixture.token, 'lost');
  }
  if (caseIds.includes('owner-volume')) await prepareVolume(c, fixture.token);
  if (caseIds.includes('publish-five-photos')) fixture.photo = photoFixture();
  return fixture;
}

async function questions(c, f, index, draftOnly) {
  const text = question + ' Mẫu ' + index;
  if (draftOnly) {
    const draft = await c.draft(f.token, 'found');
    await c.saveQuestions('setDraftVerificationQuestions', 'post-drafts/' + id(draft.draftId), f.token, text);
    return;
  }
  // All requests in this read/write scenario set the same value, so concurrent reads have a stable oracle.
  const path = 'posts/' + id(f.found.postId);
  await c.saveQuestions('replacePostVerificationQuestions', path, f.token);
  await c.api('getPostVerificationQuestions', path + '/verification-questions', 200, {
    token: f.token, validate: data => check(data?.questions?.[0]?.text === question, 'questions_not_visible_to_author'),
  });
}

async function profile(c, token, avatar) {
  const avatarUploadId = avatar ? await c.upload({ token }) : undefined;
  await c.api('getMyProfile', 'me/profile', 200, { token, validate: data => check(data?.displayName) });
  await c.api('updateMyProfile', 'me/profile', 200, {
    token, method: 'PATCH', body: { displayName: 'Thành viên kiểm thử', avatarUploadId },
    validate: data => check(data?.displayName === 'Thành viên kiểm thử' && (!avatar || data.avatarUrl), 'invalid_profile'),
  });
}

export const journeys = {
  'uc01-register': c => c.signup(),
  async 'uc02-login'(c, f) {
    const session = await c.login(f.email);
    const token = session.accessToken;
    await c.api('getCurrentSession', 'auth/sessions/current', 200, {
      token, validate: data => check(data?.accountId === session.accountId && data.role === 'member'),
    });
    await c.api('revokeCurrentSession', 'auth/sessions/current', 204, { token, method: 'DELETE' });
  },
  async 'uc03-reset'(c) {
    const email = await c.signup();
    const startedAt = performance.now();
    const received = await c.api('requestPasswordReset', 'password-reset-requests', 202, {
      method: 'POST', body: { email }, validate: c.receipt,
    });
    await c.api('getEmailRequestStatus', 'email-request-status/' + id(received.requestId), 200, {
      validate: data => check(data?.requestId === received.requestId && data.status === 'received'),
    });
    const token = await c.mail(email, 'reset', startedAt);
    await c.api('resetPassword', 'password-resets', 204, {
      method: 'POST', body: { token, newPassword: nextPassword },
    });
    await c.login(email, nextPassword);
  },
  async 'uc04-profile'(c, f, i) {
    const avatar = i % 2 === 0;
    const token = avatar ? (await c.login(await c.signup())).accessToken : f.token;
    await profile(c, token, avatar);
  },
  async 'uc05-lost'(c, f, i) {
    const result = await c.publish(f.token, 'lost', { photos: i % 2 });
    await c.ownerDetail(f.token, result.postId, 'lost');
  },
  async 'uc06-found'(c, f) {
    const result = await c.publish(f.token, 'found');
    await c.publicDetail(result.postId);
  },
  'uc07-questions': (c, f, i) => questions(c, f, i, true),
  async 'uc08-owner'(c, f) {
    await c.page('listMyPosts', 'me/posts', { type: 'lost', limit: '20' }, f.token, data => {
      check(data.items.some(row => row.postId === f.lost.postId && row.type === 'lost'), 'missing_owner_fixture');
    });
    await c.ownerDetail(f.token, f.lost.postId, 'lost');
    await c.api('getMyPostLocation', 'me/posts/' + id(f.lost.postId) + '/location', 200, {
      token: f.token, validate: data => check(data?.location?.kind === 'circle' && data.location.radiusM === circle.radiusM),
    });
  },
  'uc09-questions': (c, f, i) => questions(c, f, i, false),
  async 'uc09-edit'(c, f) {
    const edited = { ...circle, radiusM: 90 };
    const postId = f.lost.postId;
    await c.api('updatePost', 'posts/' + id(postId), 200, {
      token: f.token, method: 'PATCH', body: { location: edited },
      validate: data => check(data?.postId === postId && data.type === 'lost' && data.publishedAt === f.lost.publishedAt),
    });
    await c.api('getMyPostLocation', 'me/posts/' + id(postId) + '/location', 200, {
      token: f.token, validate: data => check(data?.location?.radiusM === edited.radiusM),
    });
  },
  'uc11-feed': (c, f, i) => c.browse(false, i % 2 ? f.token : undefined),
  'uc12-search': (c, f, i) => c.browse(true, i % 2 ? f.token : undefined),
  async 'uc12-radius'(c) {
    const query = { type: 'found', q: marker, searchLat: '21.037', searchLng: '105.782',
      searchRadiusM: '400', limit: '1' };
    const first = await c.page('listPublicPosts.radius', 'posts', query, undefined, data =>
      check(data.items.length === 1 && data.items[0].type === 'found' && data.nextCursor, 'missing_radius_fixture'));
    await c.api('listPublicPosts.radiusCursorMismatch', 'posts?' + new URLSearchParams({
      ...query, searchRadiusM: '50', cursor: first.nextCursor,
    }), 400, { validate: data => check(data?.status === 400 && data?.code, 'invalid_cursor_problem') });
  },
  async 'owner-volume'(c, f) {
    const first = await ownerPage(c, f.token, null, 1);
    check(first.nextCursor, 'missing_owner_volume_cursor');
    const second = await ownerPage(c, f.token, first.nextCursor, 2);
    const postIds = [...first.items, ...second.items].map(post => post.postId);
    check(new Set(postIds).size === postIds.length, 'duplicate_owner_volume_id');
  },
  'feed-volume': (c, f, i) => c.browse(false, i % 2 ? f.token : undefined, 20),
  'search-volume': (c, f, i) => c.browse(true, i % 2 ? f.token : undefined, 20),
  'uc13-detail': (c, f, i) => c.publicDetail(f.found.postId, i % 2 ? f.token : undefined),
  async 'uc14-share'(c, f, i) {
    const post = await c.publicDetail(f.found.postId, i % 2 ? f.token : undefined);
    const share = new URL(post.shareUrl);
    check(share.href === c.target.gateway + '/api/v1/posts/' + id(f.found.postId), 'invalid_public_share_target');
    await c.publicDetail(f.found.postId);
  },
  async 'uc20-security-email'(c) {
    const email = await c.signup();
    const session = await c.login(email);
    const startedAt = performance.now();
    await c.api('changeMyPassword', 'me/password', 204, {
      token: session.accessToken, method: 'PUT', body: { currentPassword: password, newPassword: nextPassword },
    });
    await c.mail(email, 'security', startedAt);
    await c.login(email, nextPassword);
  },
  async 'uc23-text'(c, f) {
    const draft = await c.draft(f.token, 'found');
    await c.reviewText('post-drafts/' + id(draft.draftId), f.token, draft, true);
  },
  async 'uc24-image'(c, f) {
    const published = await c.publish(f.token, 'found', { photos: 1 });
    const post = await c.publicDetail(published.postId);
    check(post.photos.length === 1 && post.photos[0].imageId === published.photos[0].imageId,
      'missing_public_image_rendition');
  },
  async 'publish-five-photos'(c, f, i) {
    const type = i % 2 ? 'lost' : 'found';
    const published = await c.publish(f.token, type, { photos: 5, photo: f.photo });
    const post = type === 'found' ? await c.publicDetail(published.postId)
      : await c.ownerDetail(f.token, published.postId, type);
    check(post.photos.length === 5 && new Set(post.photos.map(photo => photo.imageId)).size === 5,
      'invalid_photo_rendition_count');
  },
  async 'publish-discover'(c, f) {
    // Use letters so the title cannot be classified as a phone or ID number.
    const searchKey = randomUUID().replace(/-/g, '').replace(/[0-9]/g, digit => 'ghijklmnop'[Number(digit)]);
    const title = 'Ví thử xuyên cụm ' + searchKey;
    const published = await c.publish(f.token, 'found', { title });
    await c.observe('outcome.searchVisibleAfterPublication', () =>
      c.page('listPublicPosts.p1', 'posts', { type: 'found', q: searchKey, limit: '20' }, undefined,
        data => check(data.items.some(post => post.postId === published.postId && post.title === title),
          'publication_missing_from_search')));
    await c.ownerDetail(f.token, published.postId, 'found');
    await c.publicDetail(published.postId);
  },
};
