import { bodyCheck, eq, get, parallel, parallelCheck, read, request, same, save } from '../postman.mjs';
import { claimActors, decideResponse, finderResponse, seedClaimPosts } from '../shared/claim-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, [], {
  responses: { main: ['first', 'second'], decline: ['second'], race: ['first', 'second'] },
});
export const setup = () => claimActors;

export const cases = {
  'Tác giả duyệt phản hồi, đối tác nhận quyền chat và phản hồi khác hết hiệu lực': [
    ...['owner', 'first'].map(token => read('Đọc phản hồi đang chờ đúng quyền', finderResponse('main', 'first'),
      200, token, bodyCheck(eq('body.status', 'pending')))),
    read('Người ngoài không đọc được phản hồi', finderResponse('main', 'first'), 404, 'outsider'),
    decideResponse('main', 'first', 'unsupported', 400, 'owner'),
    decideResponse('main', 'first', 'accept', 404, 'first'),
    decideResponse('main', 'first', 'accept', 200, 'owner',
      bodyCheck(eq('body.status', 'accepted'), save('lostChat', 'body.conversationId'))),
    read('Phản hồi còn lại mất hiệu lực', finderResponse('main', 'second'), 200, 'second',
      bodyCheck(eq('body.status', 'superseded'), eq('body.conversationId', null))),
    decideResponse('main', 'second', 'accept', 409, 'owner'),
    decideResponse('main', 'first', 'accept', 409, 'owner'),
    read('Đối tác mở hội thoại của phản hồi Lost', 'conversations/{{lostChat}}', 200, 'first',
      bodyCheck(eq('body.interactionType', 'finderResponse'))),
    read('Hội thoại Lost không có cặp câu hỏi xác minh', 'conversations/{{lostChat}}/verification', 200, 'first',
      bodyCheck(eq('body', { viewerRole: null, state: 'notApplicable', pairs: [] }))),
    read('Người ngoài không mở được hội thoại', 'conversations/{{lostChat}}', 404, 'outsider'),
  ],
  'Từ chối và xử lý hai quyết định chấp nhận đồng thời': [
    decideResponse('decline', 'second', 'decline', 200, 'owner',
      bodyCheck(eq('body.status', 'declined'), eq('body.conversationId', null))),
    request('Chỉ một phản hồi cạnh tranh được chấp nhận', 'GET', 'conversations', 200, {
      token: 'owner',
      before: parallel(['first', 'second'].map(sender => ({
        path: finderResponse('race', sender) + '/decisions', token: 'owner', method: 'POST', body: { decision: 'accept' },
      }))),
      test: bodyCheck(parallelCheck([200, 409], save('raceChat', 'replies.find(reply => reply.status === 200).data.conversationId')),
        eq('body.items.length', 2), 'pm.expect(body.items.map(item => item.conversationId)).to.have.members([' +
        get('lostChat') + ', ' + get('raceChat') + ']);'),
    }),
    read('Hội thoại mới gắn với đúng bài', 'conversations/{{raceChat}}', 200, 'owner',
      bodyCheck(same('body.postId', 'racePost'))),
  ],
};
