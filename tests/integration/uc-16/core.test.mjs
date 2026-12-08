import { bodyCheck, eq, get, parallel, parallelCheck, problem, read, request, same, save } from '../postman.mjs';
import { claimActors, claimAnswers, claimPath, claimPost, decideClaim, seedClaimPosts, submitClaim } from '../shared/claim-requests.mjs';

const post = claimPost('main');
const list = post + '/claims';
const decision = claim => ({ path: claimPath('main', claim) + '/decisions', method: 'POST', token: 'owner', body: { decision: 'approve' } });

export const seed = (run, password) => seedClaimPosts(run, password, ['main', 'reject']);
export const setup = () => claimActors;

export const cases = {
  'Danh sách chính chủ, chi tiết riêng và cursor theo phạm vi': [
    ...submitClaim('main', 'first', 'firstClaim'),
    ...submitClaim('main', 'second', 'secondClaim'),
    read('Người gửi không đọc danh sách chính chủ', list, 404, 'first'),
    read('Người ngoài không đọc claim', claimPath('main', 'firstClaim'), 404, 'outsider'),
    decideClaim('main', 'firstClaim', 'approve', 404, 'first'),
    read('Trang đầu không trả câu trả lời và khóa sắp xếp nội bộ', list + '?limit=1', 200, 'owner',
      bodyCheck(eq('body.items.length', 1), 'pm.expect(body.items[0]).not.to.have.any.keys("answers", "cursorAt");',
        save('firstPageClaim', 'body.items[0].claimId'), save('claimCursor', 'encodeURIComponent(body.nextCursor)'))),
    read('Trang sau trả claim còn lại', list + '?limit=1&cursor={{claimCursor}}', 200, 'owner',
      bodyCheck(eq('body.nextCursor', null), 'pm.expect([body.items[0].claimId, ' + get('firstPageClaim') +
        ']).to.have.members([' + get('firstClaim') + ', ' + get('secondClaim') + ']);')),
    read('Cursor của bài không dùng cho danh sách cá nhân', 'me/claims?limit=1&cursor={{claimCursor}}', 400, 'owner'),
    read('Người gửi thấy claim của mình', 'me/claims?role=sent', 200, 'first',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].claimId', 'firstClaim'), eq('body.items[0].role', 'sent'))),
    read('Tác giả thấy hai claim nhận được', 'me/claims?role=received', 200, 'owner', bodyCheck(eq('body.items.length', 2))),
    read('Người gửi không có claim nhận được', 'me/claims?role=received', 200, 'first',
      bodyCheck(eq('body', { items: [], nextCursor: null }))),
  ],
  'Chỉ một lượt duyệt cạnh tranh thành công và tạo hội thoại': [
    request('Duyệt đồng thời ba lần trên hai claim', 'GET', list, 200, {
      token: 'owner',
      before: parallel([decision('firstClaim'), decision('firstClaim'), decision('secondClaim')]),
      test: parallelCheck([200, 409, 409],
        'replies.filter(reply => reply.status === 409).forEach(reply => pm.expect(reply.data.code).to.eql("CLAIM_DECISION_CONFLICT"));',
        'const approved = replies.find(reply => reply.status === 200).data;',
        eq('approved.status', 'approved'), 'pm.expect(approved.conversationId).to.be.a("string").and.not.be.empty;',
        save('winningClaim', 'approved.claimId'), save('winningChat', 'approved.conversationId')),
    }),
    ...[['first', 'firstClaim'], ['second', 'secondClaim']].map(([token, claim]) =>
      read('Người gửi đọc trạng thái sau khi duyệt', claimPath('main', claim), 200, token,
        bodyCheck('const won = body.claimId === ' + get('winningClaim') + ';',
          'pm.expect(body.status).to.eql(won ? "approved" : "superseded");',
          'pm.expect(body.conversationId).to.eql(won ? ' + get('winningChat') + ' : null);'))),
    read('Tác giả chỉ có một cuộc hội thoại', 'conversations', 200, 'owner',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].conversationId', 'winningChat'))),
    read('Người khác không mở thêm claim sau khi duyệt', post + '/claim-questions', 409, 'outsider'),
    request('Người khác không ghi thêm claim sau khi duyệt', 'POST', list, 409,
      { token: 'outsider', body: claimAnswers('main'), test: problem('ACTIVE_CLAIM_OR_POST_UNAVAILABLE') }),
  ],
  'Từ chối nhiều claim và ngăn đổi quyết định': [
    ...submitClaim('reject', 'outsider', 'rejectFirst'),
    ...submitClaim('reject', 'first', 'rejectSecond'),
    decideClaim('reject', 'rejectSecond', 'invalid', 400),
    ...['rejectFirst', 'rejectSecond'].map(claim => decideClaim('reject', claim, 'reject', 200, 'owner',
      bodyCheck(eq('body.status', 'rejected'), eq('body.conversationId', null)))),
    decideClaim('reject', 'rejectFirst', 'approve', 409),
  ],
};
