import { bodyCheck, eq, get, parallel, parallelCheck, read, request, same, save, write } from '../postman.mjs';
import { image, media } from '../media.mjs';

export const circle = { kind: 'circle', center: { latitude: 21.037, longitude: 105.782 }, radiusM: 60 };
const point = { kind: 'point', point: circle.center };
export const lostDraft = 'post-drafts/{{lostDraft}}';
export const foundDraft = 'post-drafts/{{foundDraft}}';
export const lost = 'me/posts/{{lostPost}}';
export const found = 'posts/{{foundPost}}';
export const questions = found + '/verification-questions';
export const claim = found + '/claims/{{claim}}';
export const question = 'Màu gì?';
export const answer = { answers: [{ questionId: '{{questionId}}', answer: 'Màu xanh ở mặt trong.' }] };
export const title = 'Ví nhặt {{searchWord}}';
export const description = 'Mô tả gần thư viện. Email riêng: {{privateEmail}}';
export const redacted = 'Mô tả đã che thông tin riêng tại thư viện.';
const privateFields = "for (const field of ['privateNote', 'location', 'verificationQuestions', 'claimAnswers', 'originalText']) pm.expect(body).not.to.have.property(field);";
export const projection = bodyCheck(same('body.postId', 'foundPost'), same('body.title', 'foundTitle'),
  eq('body.description', redacted), eq('[body.type, body.status, body.visibility]', ['found', 'open', 'visible']),
  eq('Object.keys(body.author).sort()', ['displayName']), eq('body.author.displayName', 'An Tích Hợp'),
  'pm.expect(body.areaId).to.be.a("string").and.not.be.empty;',
  'pm.expect(Date.parse(body.occurredAt)).to.eql(Date.parse(' + get('occurredAt') + '));', privateFields,
  "pm.expect(pm.response.text()).not.to.include(pm.variables.get('privateEmail'));");

export const exactFound = bodyCheck(eq('body.items.length', 1), same('body.items[0].postId', 'foundPost'));
export const empty = bodyCheck(eq('body', { items: [], nextCursor: null }));
const review = (name, test) => write(name, 'POST', foundDraft + '/text-redaction-reviews', 201, { title, description },
  'memberA', bodyCheck(save('review', 'body.reviewId'), test ?? ''));
export const publicPhotoStatus = image('B tải ảnh dẫn xuất công khai', '{{publicPhoto}}');

export const publishFound = (descriptor, { checkMissingPhoto = false, secondPhoto = false, race = false } = {}) => [
  write('A lưu tên công khai cho bài thử', 'PATCH', 'me/profile', 200, { displayName: 'An Tích Hợp' }, 'memberA'),
  write('A lưu nháp Found có điểm nhặt và ghi chú riêng', 'POST', 'post-drafts', 201,
    { type: 'found', title: 'V', description: 'X', occurredAt: '{{occurredAt}}',
      custody: 'heldByFinder', location: point, privateNote: 'Ghi chú riêng {{run}}' }, 'memberA',
    bodyCheck(eq('[body.type, body.title, body.description]', ['found', 'V', 'X']), save('foundDraft', 'body.draftId'))),
  write('A bổ sung nội dung bản nháp', 'PATCH', foundDraft, 200, { title, description }, 'memberA',
    bodyCheck(save('foundTitle', 'body.title'))),
  ...(checkMissingPhoto ? [read('B không đọc được nháp Found của A', foundDraft, 404, 'memberB')] : []),
  write('A lưu câu hỏi xác minh', 'PUT', foundDraft + '/verification-questions', 200,
    { questions: [question] }, 'memberA', bodyCheck(eq('body.questions[0].text', question))),
  ...(checkMissingPhoto ? [
    review('A đọc bản xem trước khi chưa có ảnh'),
    write('Chưa có ảnh thì không xuất bản', 'POST', foundDraft + '/publications', 422,
      { textReviewId: '{{review}}' }, 'memberA', bodyCheck(eq('body.errors[0].field', 'photoUploadIds'))),
  ] : []),
  ...media('foundPhoto', foundDraft + '/uploads', descriptor),
  ...(secondPhoto ? media('secondPhoto', foundDraft + '/uploads', secondPhoto, 'tests/integration/photo-second.jpg') : []),
  write('A gắn ảnh đã xử lý vào nháp', 'PATCH', foundDraft, 200, {
    photoUploadIds: ['{{foundPhotoUpload}}', ...(secondPhoto ? ['{{secondPhotoUpload}}'] : [])],
  }, 'memberA'),
  review('Bản xem trước hiện hành tự che địa chỉ email',
    "pm.expect(body.descriptionPreview).not.to.include(pm.variables.get('privateEmail'));"),
  write('A lưu văn bản đã che', 'PUT', foundDraft + '/text-redaction-reviews/{{review}}/manual-redaction', 200,
    { titlePreview: title, descriptionPreview: redacted }, 'memberA', bodyCheck(eq('body.descriptionPreview', redacted), save('review', 'body.reviewId'))),
  race ? request('A xác nhận đồng thời, chỉ một lần xuất bản thành công', 'GET', foundDraft, 200, {
    token: 'memberA', before: parallel(Array.from({ length: 2 }, () => ({
      path: foundDraft + '/publications', method: 'POST', token: 'memberA', body: { textReviewId: '{{review}}' },
    }))),
    test: parallelCheck([201, 409], 'const published = replies.find(reply => reply.status === 201).data;',
      eq('published.type', 'found'), save('foundPost', 'published.postId')),
  }) : write('A xác nhận xuất bản', 'POST', foundDraft + '/publications', 201, { textReviewId: '{{review}}' }, 'memberA',
    bodyCheck(eq('body.type', 'found'), save('foundPost', 'body.postId'))),
];

export const publishLost = [
  write('Chuẩn bị nháp Lost có vùng riêng', 'POST', 'post-drafts', 201,
    { type: 'lost', title: 'Ví mất', description: 'Dữ liệu kiểm thử', occurredAt: '{{occurredAt}}', location: circle },
    'memberA', bodyCheck(save('lostDraft', 'body.draftId'))),
  write('Chuẩn bị bài Lost của A', 'POST', lostDraft + '/publications', 201, {}, 'memberA',
    bodyCheck(save('lostPost', 'body.postId'))),
];

export const submitClaim = [
  read('Tải bộ câu hỏi của bài thử', found + '/claim-questions', 200, 'memberB',
    bodyCheck(save('questionId', 'body.questions[0].questionId'))),
  write('Chuẩn bị claim đang chờ của B', 'POST', found + '/claims', 201, answer, 'memberB',
    bodyCheck(save('claim', 'body.claimId'))),
];

export const prepareRedactionDraft = write('Chuẩn bị nháp có văn bản mẫu', 'POST', 'post-drafts', 201,
  { type: 'found', title: 'Ví thử', description, occurredAt: '{{occurredAt}}', custody: 'heldByFinder' }, 'memberA',
  bodyCheck(save('redactionDraft', 'body.draftId')));
