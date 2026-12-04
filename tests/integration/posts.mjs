import { bodyCheck, check, eq, get, problem, read, request, same, save, write } from './postman.mjs';
import { image, media } from './media.mjs';

const circle = { kind: 'circle', center: { latitude: 21.037, longitude: 105.782 }, radiusM: 60 };
const point = { kind: 'point', point: circle.center };
const lostDraft = 'post-drafts/{{lostDraft}}';
const foundDraft = 'post-drafts/{{foundDraft}}';
const lost = 'me/posts/{{lostPost}}';
const found = 'posts/{{foundPost}}';
const questions = found + '/verification-questions';
const claim = found + '/claims/{{claim}}';
const question = 'Màu gì?';
const answer = { answers: [{ questionId: '{{questionId}}', answer: 'Màu xanh ở mặt trong.' }] };
const title = 'Ví nhặt {{searchWord}}';
const description = 'Mô tả gần thư viện. Email riêng: {{privateEmail}}';
const redacted = 'Mô tả đã che thông tin riêng tại thư viện.';
const privateFields = "for (const field of ['privateNote', 'location', 'verificationQuestions', 'claimAnswers', 'originalText']) pm.expect(body).not.to.have.property(field);";
export const projection = bodyCheck(same('body.postId', 'foundPost'), same('body.title', 'foundTitle'),
  eq('body.description', redacted), eq('[body.type, body.status, body.visibility]', ['found', 'open', 'visible']),
  eq('Object.keys(body.author).sort()', ['avatarUrl', 'displayName']), eq('body.author.displayName', 'An Tích Hợp'),
  'pm.expect(body.areaId).to.be.a("string").and.not.be.empty;',
  'pm.expect(Date.parse(body.occurredAt)).to.eql(Date.parse(' + get('occurredAt') + '));', privateFields,
  "pm.expect(pm.response.text()).not.to.include(pm.variables.get('privateEmail'));");

const exactFound = bodyCheck(eq('body.items.length', 1), same('body.items[0].postId', 'foundPost'));
const empty = bodyCheck(eq('body', { items: [], nextCursor: null }));
const review = (name, test) => write(name, 'POST', foundDraft + '/text-redaction-reviews', 201, { title, description },
  'memberA', bodyCheck(save('review', 'body.reviewId'), test ?? ''));
const publicPhotoStatus = image('B tải ảnh dẫn xuất công khai', '{{publicPhoto}}');

export function posts(descriptor) {
  return {
    UC05: {
      'Lưu nháp, chọn vùng và xác nhận bài báo mất riêng tư': [
        write('A lưu nháp báo mất với tiêu đề và mô tả một ký tự', 'POST', 'post-drafts', 201,
          { type: 'lost', title: 'V', description: 'X', occurredAt: '{{occurredAt}}' }, 'memberA',
          bodyCheck(eq('[body.title, body.description, body.location]', ['V', 'X', null]), save('lostDraft', 'body.draftId'))),
        write('Thiếu vùng chặn xác nhận', 'POST', lostDraft + '/publications', 422, {}, 'memberA'),
        write('A chọn vùng mất và bổ sung tiêu đề', 'PATCH', lostDraft, 200, { location: circle, title: 'Bài báo mất {{run}}' },
          'memberA', bodyCheck(eq('body.location', circle))),
        read('A đọc bản xem trước riêng tư', lostDraft, 200, 'memberA', bodyCheck(eq('body.location', circle))),
        write('A xác nhận báo mất với ảnh tùy chọn bỏ trống', 'POST', lostDraft + '/publications', 201, {}, 'memberA',
          bodyCheck(eq('body.type', 'lost'), save('lostPost', 'body.postId'))),
        read('A mở đúng bài vừa lưu trong Bài viết của tôi', lost, 200, 'memberA',
          bodyCheck(same('body.postId', 'lostPost'), eq('body.status', 'open'))),
      ],
      'Xác nhận lặp và bảo vệ bài Lost': [
        write('Không tạo bài thứ hai từ cùng nháp', 'POST', lostDraft + '/publications', 409, {}, 'memberA'),
        read('B không đọc được nháp của A', lostDraft, 404, 'memberB'),
        read('B không đọc được chi tiết chính chủ của A', lost, 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
        read('B không đọc được bài Lost qua đường công khai', 'posts/{{lostPost}}', 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
        read('Tìm công khai không trả bài báo mất', 'posts?type=lost&q={{run}}', 200, 'memberB', empty),
      ],
    },
    UC06: {
      'A đăng bài báo nhặt và B tìm thấy đúng bài vừa đăng': [
        write('A lưu nháp Found có điểm nhặt và ghi chú riêng', 'POST', 'post-drafts', 201,
          { type: 'found', title: 'V', description: 'X', occurredAt: '{{occurredAt}}',
            custody: 'heldByFinder', location: point, privateNote: 'Ghi chú riêng {{run}}' }, 'memberA',
          bodyCheck(eq('[body.type, body.title, body.description]', ['found', 'V', 'X']), save('foundDraft', 'body.draftId'))),
        write('A bổ sung nội dung bản nháp', 'PATCH', foundDraft, 200, { title, description }, 'memberA',
          bodyCheck(save('foundTitle', 'body.title'))),
        read('B không đọc được nháp Found của A', foundDraft, 404, 'memberB'),
        write('A lưu câu hỏi xác minh', 'PUT', foundDraft + '/verification-questions', 200,
          { questions: [question] }, 'memberA', bodyCheck(eq('body.questions[0].text', question))),
        review('A đọc bản xem trước khi chưa có ảnh'),
        write('Chưa có ảnh thì không xuất bản', 'POST', foundDraft + '/publications', 422,
          { textReviewId: '{{review}}' }, 'memberA', bodyCheck(eq('body.errors[0].field', 'photoUploadIds'))),
        ...media('foundPhoto', foundDraft + '/uploads', descriptor),
        write('A gắn ảnh đã xử lý vào nháp', 'PATCH', foundDraft, 200, { photoUploadIds: ['{{foundPhotoUpload}}'] }, 'memberA'),
        review('Bản xem trước hiện hành tự che địa chỉ email',
          "pm.expect(body.descriptionPreview).not.to.include(pm.variables.get('privateEmail'));"),
        write('A lưu văn bản đã che', 'PUT', foundDraft + '/text-redaction-reviews/{{review}}/manual-redaction', 200,
          { titlePreview: title, descriptionPreview: redacted }, 'memberA', bodyCheck(eq('body.descriptionPreview', redacted), save('review', 'body.reviewId'))),
        write('A xác nhận xuất bản', 'POST', foundDraft + '/publications', 201, { textReviewId: '{{review}}' }, 'memberA',
          bodyCheck(eq('body.type', 'found'), save('foundPost', 'body.postId'))),
        read('B tìm theo từ khóa và nhận đúng ID vừa xuất bản', 'posts?type=found&q={{searchWord}}', 200, 'memberB', exactFound),
        read('B mở đúng chi tiết từ kết quả', found, 200, 'memberB', projection),
      ],
      'Gửi lại xác nhận xuất bản không nhân đôi bài Found': [
        write('Nháp đã đăng trả xung đột', 'POST', foundDraft + '/publications', 409,
          { textReviewId: '{{review}}' }, 'memberA'),
        read('B tìm lại vẫn chỉ thấy một bài đúng ID', 'posts?type=found&q={{searchWord}}', 200, 'memberB', exactFound),
      ],
    },
    UC07: {
      'Lưu riêng 1–3 câu hỏi từ 1 đến 200 ký tự': [
        write('Biên một ký tự được lưu', 'PUT', questions, 200, { questions: ['?'] }, 'memberA',
          bodyCheck(eq('body.questions[0].text', '?'))),
        write('Ba câu, trong đó một câu ở biên 200 ký tự, được lưu', 'PUT', questions, 200,
          { questions: ['x'.repeat(200), 'Màu gì?', 'Dấu gì?'] }, 'memberA',
          bodyCheck(eq('body.questions.map(q => q.text.length)', [200, 7, 7]))),
        ...[['Không có câu nào', []], ['Câu dài 201 ký tự', ['x'.repeat(201)]], ['Có bốn câu', ['1', '2', '3', '4']]]
          .map(([name, input]) => write(name + ' bị từ chối', 'PUT', questions, 400, { questions: input }, 'memberA')),
        write('Không nhận đáp án chuẩn', 'PUT', questions, 400, { questions: [question], correctAnswer: 'mẫu' }, 'memberA'),
        write('A lưu câu hỏi về đặc điểm riêng', 'PUT', questions, 200, { questions: [question] }, 'memberA'),
        read('A đọc lại câu hỏi vừa lưu', questions, 200, 'memberA',
          bodyCheck(eq('body.questions.map(q => q.text)', [question]), save('questionId', 'body.questions[0].questionId'))),
        read('B không đọc được endpoint quản lý câu hỏi', questions, 404, 'memberB'),
        read('Chi tiết công khai không chứa câu hỏi', found, 200, undefined, projection),
      ],
      'Khóa chỉnh sửa sau claim đầu tiên': [
        write('B gửi claim để kiểm khóa sau yêu cầu đầu tiên', 'POST', found + '/claims', 201, answer, 'memberB',
          bodyCheck(eq('body.status', 'pending'), save('claim', 'body.claimId'))),
        write('A bị chặn sửa câu hỏi', 'PUT', questions, 409, { questions: ['Câu thay mới?'] },
          'memberA', problem('VERIFICATION_QUESTIONS_LOCKED')),
        read('Câu hỏi cũ còn nguyên', questions, 200, 'memberA', bodyCheck(same('body.questions[0].questionId', 'questionId'))),
      ],
    },
    UC08: {
      'Xem bài Lost và Found chính chủ, với trạng thái và lịch sử': [
        read('A thấy đúng hai bài vừa đăng trong danh sách', 'me/posts', 200, 'memberA', bodyCheck(
          'pm.expect(body.items.map(item => item.postId)).to.have.members([' + get('lostPost') + ',' + get('foundPost') + ']);',
          'const post = body.items.find(item => item.postId === ' + get('foundPost') + ');',
          eq('[post.status, post.visibility, post.newClaimCount, post.newResponseCount]', ['open', 'visible', 1, 0]))),
        read('A mở chi tiết Lost và đọc vùng riêng', lost + '/location', 200, 'memberA', bodyCheck(eq('body.location', circle))),
        read('A xem lịch sử claim vừa nhận', 'me/posts/{{foundPost}}/interaction-history', 200, 'memberA',
          bodyCheck('pm.expect(body.items.map(item => item.interactionId)).to.include(' + get('claim') + ');')),
        read('B thấy danh sách trống của chính mình', 'me/posts', 200, 'memberB', empty),
        read('B không thấy lịch sử bài của A', 'me/posts/{{foundPost}}/interaction-history', 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
      ],
    },
    UC09: {
      'Trường câu hỏi của bài Found khóa sau yêu cầu nhận đồ': [
        write('A không thể sửa câu hỏi của bài đang được xác minh', 'PUT', questions, 409,
          { questions: ['Câu thay mới?'] }, 'memberA', problem('VERIFICATION_QUESTIONS_LOCKED')),
      ],
    },
    UC13: {
      'Khách và thành viên xem cùng bản chi tiết công khai': [
        read('Khách mở đúng bài vừa đăng', found, 200, undefined,
          check(projection, eq('body.photos.length', 1), save('publicPhoto', 'body.photos[0].url'))),
        read('Thành viên mở cùng chi tiết', found, 200, 'memberB', projection),
        structuredClone(publicPhotoStatus),
        read('Bài ẩn không trả dữ liệu chi tiết', 'posts/{{hiddenPost}}', 404, 'memberB', problem('RESOURCE_NOT_FOUND')),
        read('Bài không tồn tại không trả dữ liệu chi tiết', 'posts/{{missingId}}', 404, undefined, problem('RESOURCE_NOT_FOUND')),
      ],
    },
    UC14: {
      'Người nhận mở liên kết và chỉ tải chi tiết công khai': [
        read('Lấy liên kết chia sẻ từ bài công khai', found, 200, undefined, check(projection,
          'pm.expect(body.shareUrl).to.eql(' + get('gateway') + ' + "/share/posts/" + ' + get('foundPost') + ');',
          save('shareUrl', 'body.shareUrl'))),
        request('Người nhận tải trang đích HTTPS', 'GET', '{{shareUrl}}', 200, { direct: true,
          test: check("pm.expect(pm.response.headers.get('Content-Type')).to.include('text/html');",
            eq("pm.response.headers.get('Cache-Control')", 'no-store'),
            "pm.expect(pm.response.text()).to.include('/share/assets/post.js');") }),
        read('API của trang đích chỉ cung cấp dữ liệu công khai', found, 200, undefined, projection),
        request('Trang đích của bài ẩn bắt đầu với khung trống', 'GET', '{{gateway}}/share/posts/{{hiddenPost}}', 200,
          { direct: true, test: "pm.expect(pm.response.text()).to.include('<article id=\"post\" aria-labelledby=\"title\" hidden>');" }),
        read('Trang đích không tải được dữ liệu của bài ẩn', 'posts/{{hiddenPost}}', 404, undefined, problem('RESOURCE_NOT_FOUND')),
      ],
    },
    UC15: {
      'Người gửi đọc lại đúng claim, tác giả thấy yêu cầu và người khác bị từ chối': [
        read('B mở yêu cầu vừa gửi', claim, 200, 'memberB', bodyCheck(same('body.claimId', 'claim'), eq('body.status', 'pending'))),
        read('A đọc yêu cầu đến bài mình', claim, 200, 'memberA', bodyCheck(same('body.claimId', 'claim'))),
        read('Khách chưa đọc được câu hỏi nhận đồ', found + '/claim-questions', 401),
        read('Thành viên thứ ba không đọc được claim', claim, 404, 'resetNewSession'),
        read('C gửi yêu cầu mới và nhận đúng câu hỏi', found + '/claim-questions', 200, 'resetNewSession',
          bodyCheck(same('body.questions[0].questionId', 'questionId'))),
        write('C gửi câu hỏi không thuộc phiên bản hiện tại bị từ chối', 'POST', found + '/claims', 422,
          { answers: [{ questionId: '{{missingId}}', answer: 'Màu xanh' }] }, 'resetNewSession'),
        write('C gửi câu trả lời hợp lệ', 'POST', found + '/claims', 201, answer, 'resetNewSession',
          bodyCheck(eq('body.status', 'pending'), save('claimC', 'body.claimId'))),
        write('C gửi lặp trong khi claim còn chờ thì bị từ chối', 'POST', found + '/claims', 409, answer, 'resetNewSession',
          problem('ACTIVE_CLAIM_OR_POST_UNAVAILABLE')),
        read('C mở đúng claim của mình', found + '/claims/{{claimC}}', 200, 'resetNewSession',
          bodyCheck(same('body.claimId', 'claimC'))),
      ],
    },
    UC16: {
      'Tác giả đọc chi tiết claim đến bài mình': [
        read('A mở đúng claim đã nhận', claim, 200, 'memberA', bodyCheck(same('body.claimId', 'claim'), eq('body.status', 'pending'))),
        read('Người ngoài không xem được chi tiết claim của B', claim, 404, 'resetNewSession'),
      ],
    },
    UC23: {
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
    },
    UC24: {
      'Người xem chỉ truy cập ảnh đã xử lý tự động': [
        read('Chi tiết chỉ tham chiếu ảnh dẫn xuất', found, 200, 'memberB', bodyCheck(eq('body.photos.length', 1),
          "pm.expect(body.photos[0].url).to.match(/\\/api\\/v1\\/posts\\/[^/]+\\/photos\\/[^/]+$/);")),
        structuredClone(publicPhotoStatus),
        read('B không đọc được upload riêng', 'uploads/{{foundPhotoUpload}}', 404, 'memberB'),
      ],
    },
    UC25: {
      'Tác giả nhận gợi ý mẫu và quyết định câu nào được lưu': [
        write('A nhận gợi ý mẫu từ nháp', 'POST', 'post-drafts/{{redactionDraft}}/verification-question-suggestions',
          200, undefined, 'memberA', bodyCheck(eq('body.source', 'categoryTemplate'),
            'pm.expect(body.questions.length).to.be.within(3, 5);', save('suggestion', 'body.questions[0]'))),
        read('Gợi ý chưa tự lưu vào nháp', 'post-drafts/{{redactionDraft}}', 200, 'memberA',
          bodyCheck(eq('body.verificationQuestions', []))),
        write('A chọn và lưu đúng một gợi ý', 'PUT', 'post-drafts/{{redactionDraft}}/verification-questions', 200,
          { questions: ['{{suggestion}}'] }, 'memberA', bodyCheck(same('body.questions[0].text', 'suggestion'))),
        write('B không lấy gợi ý trên nháp của A', 'POST', 'post-drafts/{{redactionDraft}}/verification-question-suggestions',
          404, undefined, 'memberB'),
      ],
    },
  };
}
