import { bodyCheck, eq, read, save, write } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { found, title, description, projection, publishFound } from '../shared/publication-requests.mjs';

export const setup = descriptor => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
  ...publishFound(descriptor),
];

const draft = 'post-drafts/{{redactionDraft}}';
const review = draft + '/text-redaction-reviews/{{redactionReview}}';

export const cases = {
    'A giữ riêng văn bản gốc và B chỉ đọc bản đã che': [
      write('A tạo bản nháp thử riêng để đọc văn bản gốc', 'POST', 'post-drafts', 201,
        { type: 'found', title: 'Ví thử', description, occurredAt: '{{occurredAt}}', custody: 'heldByFinder' }, 'memberA',
        bodyCheck(save('redactionDraft', 'body.draftId'))),
      write('A tạo bản duyệt để xem văn bản gốc', 'POST', 'post-drafts/{{redactionDraft}}/text-redaction-reviews',
        201, { title: 'Ví thử', description }, 'memberA', bodyCheck(save('redactionReview', 'body.reviewId'))),
      read('A đọc được văn bản gốc', 'post-drafts/{{redactionDraft}}/text-redaction-reviews/{{redactionReview}}/original-text', 200, 'memberA',
        bodyCheck("pm.expect(body.description).to.include(pm.variables.get('privateEmail'));")),
      read('B không đọc được văn bản gốc', 'post-drafts/{{redactionDraft}}/text-redaction-reviews/{{redactionReview}}/original-text', 404, 'memberB'),
      read('Chi tiết công khai chỉ hiện bản đã che', found, 200, 'memberB', projection),
    ],
    'Từ chối nội dung thủ công còn nhạy cảm và vô hiệu bản duyệt cũ': [
      read('B đọc bản xem trước riêng bị từ chối', review, 404, 'memberB'),
      write('Còn email trong bản che thủ công', 'PUT', review + '/manual-redaction', 422,
        { titlePreview: 'Ví thử', descriptionPreview: description }, 'memberA',
        bodyCheck(eq('body.errors[0].code', 'TEXT_REDACTION_REQUIRED'))),
      read('Bản xem trước hợp lệ còn giữ nguyên sau khi từ chối', review, 200, 'memberA',
        bodyCheck(eq('body.mode', 'assisted'))),
      write('Lưu bản che thủ công hợp lệ', 'PUT', review + '/manual-redaction', 200,
        { titlePreview: 'Ví thử', descriptionPreview: 'Mô tả công khai an toàn.' }, 'memberA',
        bodyCheck(eq('body.mode', 'manual'), eq('body.publishable', true), save('redactionReview', 'body.reviewId'))),
      write('A sửa nội dung nháp sau khi duyệt', 'PATCH', draft, 200,
        { description: 'Nội dung đã sửa sau khi duyệt.' }, 'memberA'),
      read('Bản xem trước đã cũ không còn truy cập được', review, 404, 'memberA'),
      write('Bản xem trước đã cũ không thể ghi', 'PUT', review + '/manual-redaction', 409,
        { titlePreview: 'Ví thử', descriptionPreview: 'Mô tả khác.' }, 'memberA'),
    ],
};
