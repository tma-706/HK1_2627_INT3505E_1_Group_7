import { bodyCheck, eq, get, parallel, parallelCheck, problem, read, request, same, save, write } from '../postman.mjs';
import { login } from '../shared/identity-requests.mjs';
import { claimAnswers, claimPath, claimPost, decideClaim, seedClaimPosts } from '../shared/claim-requests.mjs';
import { found, claim, answer, publishFound, submitClaim } from '../shared/publication-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, ['quota', 'within', 'expired'], {
  quotas: { within: 719.98, expired: 720 },
});

export const setup = descriptor => [
  login('Tác giả đăng nhập', 'emailA', 'memberA'),
  login('Người gửi đăng nhập', 'emailB', 'memberB'),
  ...publishFound(descriptor),
  login('Thành viên khác đăng nhập', 'emailC', 'memberC'),
  ...submitClaim,
];

export const cases = {
    'Người gửi đọc lại đúng claim, tác giả thấy yêu cầu và người khác bị từ chối': [
      read('B mở yêu cầu vừa gửi', claim, 200, 'memberB', bodyCheck(same('body.claimId', 'claim'), eq('body.status', 'pending'))),
      read('A đọc yêu cầu đến bài mình', claim, 200, 'memberA', bodyCheck(same('body.claimId', 'claim'))),
      read('Khách chưa đọc được câu hỏi nhận đồ', found + '/claim-questions', 401),
      read('Thành viên thứ ba không đọc được claim', claim, 404, 'memberC'),
      read('C gửi yêu cầu mới và nhận đúng câu hỏi', found + '/claim-questions', 200, 'memberC',
        bodyCheck(same('body.questions[0].questionId', 'questionId'))),
      write('C gửi câu hỏi không thuộc phiên bản hiện tại bị từ chối', 'POST', found + '/claims', 422,
        { answers: [{ questionId: '{{missingId}}', answer: 'Màu xanh' }] }, 'memberC'),
      write('C gửi câu trả lời hợp lệ', 'POST', found + '/claims', 201, answer, 'memberC',
        bodyCheck(eq('body.status', 'pending'), save('claimC', 'body.claimId'))),
      write('C gửi lặp trong khi claim còn chờ thì bị từ chối', 'POST', found + '/claims', 409, answer, 'memberC',
        problem('ACTIVE_CLAIM_OR_POST_UNAVAILABLE')),
      read('C thấy đúng yêu cầu đã gửi trong danh sách chính chủ', 'me/claims?role=sent', 200, 'memberC',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].claimId', 'claimC'))),
    read('C mở đúng claim của mình', found + '/claims/{{claimC}}', 200, 'memberC',
        bodyCheck(same('body.claimId', 'claimC'))),
    ],
  'SCN-UC15-04/05 · Gửi đồng thời, hạn mức 30 ngày và lịch sử': [
    read('Tác giả không mở câu hỏi để tự gửi claim', claimPost('quota') + '/claim-questions', 404, 'memberA'),
    write('Khách không gửi được claim', 'POST', claimPost('quota') + '/claims', 401, claimAnswers('quota')),
    write('Câu trả lời sai kiểu bị từ chối', 'POST', claimPost('quota') + '/claims', 400, { answers: 'invalid' }, 'memberB'),
    login('Người gửi mở phiên thứ hai', 'emailB', 'secondSession'),
    request('Hai phiên gửi đồng thời chỉ tạo một claim', 'GET', 'me/claims?role=sent', 200, {
      token: 'memberB',
      before: parallel(['memberB', 'secondSession'].map(token => ({
        path: claimPost('quota') + '/claims', method: 'POST', token, body: claimAnswers('quota'),
      }))),
      test: bodyCheck(parallelCheck([201, 409],
        'const accepted = replies.find(reply => reply.status === 201);',
        'pm.expect(accepted.location).to.eql(pm.variables.replaceIn("/api/v1/' + claimPost('quota') + '/claims/") + accepted.data.claimId);',
        'pm.expect(replies.find(reply => reply.status === 409).data.code).to.eql("ACTIVE_CLAIM_OR_POST_UNAVAILABLE");',
        save('firstQuotaClaim', 'accepted.data.claimId')),
        'pm.expect(body.items.filter(item => item.postId === ' + get('quotaPost') + ').length).to.eql(1);'),
    }),
    decideClaim('quota', 'firstQuotaClaim', 'reject', 200, 'memberA'),
    ...[2, 3].flatMap(number => [
      write('Gửi lại sau khi claim trước bị từ chối', 'POST', claimPost('quota') + '/claims', 201,
        claimAnswers('quota'), 'memberB', bodyCheck(save('quotaClaim' + number, 'body.claimId'))),
      decideClaim('quota', 'quotaClaim' + number, 'reject', 200, 'memberA'),
    ]),
    read('Hết hạn mức không tải được câu hỏi để gửi thêm', claimPost('quota') + '/claim-questions', 409, 'memberB'),
    write('Gửi lần bốn trả mã hạn mức và thời gian chờ', 'POST', claimPost('quota') + '/claims', 429, claimAnswers('quota'), 'memberB',
      bodyCheck(eq('body.code', 'CLAIM_ATTEMPT_LIMIT'), 'pm.expect(Number(pm.response.headers.get("Retry-After"))).to.be.above(0);')),
    read('Hạn mức không ảnh hưởng người gửi khác', claimPost('quota') + '/claim-questions', 200, 'memberC'),
    write('Lượt cũ vẫn tính ngay trước mốc 30 ngày', 'POST', claimPost('within') + '/claims', 429,
      claimAnswers('within'), 'memberB', problem('CLAIM_ATTEMPT_LIMIT')),
    write('Lượt đã đủ 30 ngày rời khỏi hạn mức', 'POST', claimPost('expired') + '/claims', 201,
      claimAnswers('expired'), 'memberB', bodyCheck(save('latestClaim', 'body.claimId'))),
    read('Claim mới đọc lại đúng trạng thái', claimPath('expired', 'latestClaim'), 200, 'memberB', bodyCheck(eq('body.status', 'pending'))),
    read('Lịch sử người gửi xếp claim mới trước', 'me/claims?role=sent&limit=1', 200, 'memberB',
      bodyCheck(same('body.items[0].claimId', 'latestClaim'), save('historyCursor', 'encodeURIComponent(body.nextCursor)'))),
    read('Trang sau không lặp lại claim mới nhất', 'me/claims?role=sent&limit=1&cursor={{historyCursor}}', 200, 'memberB',
      bodyCheck('pm.expect(body.items[0].claimId).not.to.eql(' + get('latestClaim') + ');')),
    read('Người khác không dùng cursor lịch sử cá nhân', 'me/claims?role=sent&limit=1&cursor={{historyCursor}}', 400, 'memberC'),
  ],
};
