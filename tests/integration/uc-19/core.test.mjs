import { bodyCheck, eq, get, parallel, parallelCheck, read, request, same, save, write } from '../postman.mjs';
import { answerText, approveClaim, claimActors, claimPost, decideResponse, question, seedClaimPosts, submitClaim } from '../shared/claim-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, ['main', 'secondChat'], {
  responses: { lost: ['outsider'] }, expiredChat: true,
});
export const setup = () => claimActors;

const chat = 'conversations/{{chat}}';
const messages = chat + '/messages';
const report = messages + '/{{ownerMessage}}/reports';
const textA = 'Bạn có thể đến thư viện lúc 15 giờ không?';
const textB = 'Mình sẽ đến lúc 15 giờ.';
const empty = { items: [], nextCursor: null };
const send = (token, text) => ({ path: messages, method: 'POST', token, body: { text } });

export const cases = {
  'Duyệt claim mở chat và xác minh chỉ cho hai bên': [
    ...submitClaim('main', 'second', 'pending'),
    read('Claim đang chờ chưa có hội thoại', 'conversations', 200, 'second', bodyCheck(eq('body', empty))),
    read('ID claim không mở được hội thoại', 'conversations/{{pending}}', 404, 'second'),
    ...approveClaim('main', 'first', 'accepted', 'chat'),
    ...[['owner', 'postAuthor'], ['first', 'claimant']].map(([token, role]) => read('Đọc bộ xác minh theo vai trò',
      chat + '/verification', 200, token, bodyCheck(eq('body.viewerRole', role), eq('body.state', 'available'),
        same('body.pairs[0].questionId', 'mainQuestion'), eq('body.pairs[0].questionText', question),
        eq('body.pairs[0].answerText', answerText)))),
    read('Người ngoài không đọc được xác minh', chat + '/verification', 404, 'outsider'),
    read('Người ngoài có danh sách hội thoại rỗng', 'conversations', 200, 'outsider', bodyCheck(eq('body', empty))),
    read('Khách không mở được chat', chat, 401),
    read('Người ngoài không mở chat', chat, 404, 'outsider'),
    read('Người gửi claim chưa được duyệt không đọc tin', messages, 404, 'second'),
    write('Người gửi claim chưa được duyệt không gửi tin', 'POST', messages, 404, { text: 'Thử.' }, 'second'),
    read('Chat đang mở cho hai bên nhắn tin', chat, 200, 'owner', bodyCheck(eq('body.mode', 'readWrite'))),
    read('Hội thoại trỏ về đúng claim của người gửi', 'conversations', 200, 'first', bodyCheck(same('body.items[0].interactionId', 'accepted'))),
  ],
  'Gửi tin hai chiều, kiểm nội dung, liên kết và phân trang': [
    ...[{ text: '' }, { text: '   ' }, { text: '😀'.repeat(2001) }, { text: 'Có\u0000NUL' }, { text: 'Chào', attachment: 'x' }]
      .map(body => write('Từ chối nội dung tin sai định dạng', 'POST', messages, 400, body, 'owner')),
    request('Hai bên gửi tin đồng thời và đọc lại tin đã lưu', 'GET', messages, 200, {
      token: 'owner', before: parallel([send('owner', textA), send('first', textB)]),
      test: bodyCheck(parallelCheck([201, 201],
        same('replies[0].data.senderId', 'ownerAccount'), same('replies[1].data.senderId', 'firstAccount'),
        eq('replies[0].data.text', textA), eq('replies[1].data.text', textB),
        'replies.forEach(reply => pm.expect(reply.location).to.eql(pm.variables.replaceIn("/api/v1/' + messages + '/") + reply.data.messageId));',
        save('ownerMessage', 'replies[0].data.messageId'), save('firstMessage', 'replies[1].data.messageId')),
        'pm.expect(body.items).to.have.deep.members(replies.map(reply => reply.data));'),
    }),
    read('Đối tác đọc tin tác giả theo ID', messages + '/{{ownerMessage}}', 200, 'first', bodyCheck(eq('body.text', textA))),
    read('Tác giả đọc tin đối tác theo ID', messages + '/{{firstMessage}}', 200, 'owner', bodyCheck(eq('body.text', textB))),
    read('Người ngoài không đọc tin theo ID', messages + '/{{ownerMessage}}', 404, 'outsider'),
    read('Đối tác lấy trang đầu', messages + '?limit=1', 200, 'first',
      bodyCheck(eq('body.items.length', 1), save('messagePageOne', 'body.items[0].messageId'),
        'pm.expect(body.nextCursor).to.be.a("string").and.not.be.empty;', save('messageCursor', 'encodeURIComponent(body.nextCursor)'))),
    read('Đối tác lấy đúng tin còn lại', messages + '?limit=1&cursor={{messageCursor}}', 200, 'first',
      bodyCheck(eq('body.nextCursor', null), 'pm.expect([body.items[0].messageId, ' + get('messagePageOne') +
        ']).to.have.members([' + get('ownerMessage') + ', ' + get('firstMessage') + ']);')),
    read('Tác giả không dùng được cursor của đối tác', messages + '?limit=1&cursor={{messageCursor}}', 400, 'owner'),
  ],
  'Báo cáo tin và bảo vệ biên nhận': [
    write('Người ngoài không báo cáo được tin', 'POST', report, 404, { reason: 'spam' }, 'outsider'),
    write('Không chấp nhận lý do sai', 'POST', report, 400, { reason: 'unsupported' }, 'first'),
    write('Người đọc được tin gửi báo cáo', 'POST', report, 201, { reason: 'spam' }, 'first',
      bodyCheck(save('receipt', 'pm.response.headers.get("Location").slice("/api/v1/".length)'), save('reportBody', 'JSON.stringify(body)'))),
    read('Người báo cáo đọc lại biên nhận', '{{receipt}}', 200, 'first',
      bodyCheck('pm.expect(body).to.eql(JSON.parse(' + get('reportBody') + '));')),
    read('Người gửi tin không thấy biên nhận của đối tác', '{{receipt}}', 404, 'owner'),
  ],
  'Đóng, trao trả và hết thời hạn lưu lịch sử chat': [
    write('Tác giả đóng bài', 'POST', claimPost('main') + '/closures', 200, { reason: 'noLongerNeeded' }, 'owner'),
    read('Bài đóng có chat chỉ đọc', chat, 200, 'owner', bodyCheck(eq('body.mode', 'readOnly'))),
    read('Đối tác còn đọc hai tin cũ', messages, 200, 'first', bodyCheck(eq('body.items.length', 2))),
    write('Không gửi thêm tin sau khi đóng', 'POST', messages, 409, { text: 'Thử.' }, 'owner'),
    ...approveClaim('secondChat', 'second', 'secondClaim', 'secondChat'),
    ...['😀', '😀'.repeat(2000)].map(text => write('Lưu đúng tin Unicode hợp lệ', 'POST', 'conversations/{{secondChat}}/messages',
      201, { text }, 'owner', bodyCheck(eq('body.text', text)))),
    write('Mở yêu cầu trao trả', 'POST', claimPost('secondChat') + '/closures', 200, { reason: 'returnedViaApp' }, 'owner',
      bodyCheck(save('requestId', 'body.returnRequest.requestId'))),
    write('Đối tác xác nhận đã nhận đồ', 'POST', claimPost('secondChat') + '/return-confirmations', 200,
      { requestId: '{{requestId}}' }, 'second', bodyCheck(eq('body.status', 'returned'))),
    read('Bài đã trả có chat chỉ đọc', 'conversations/{{secondChat}}', 200, 'owner', bodyCheck(eq('body.mode', 'readOnly'))),
    write('Không gửi thêm tin sau khi trao trả', 'POST', 'conversations/{{secondChat}}/messages', 409, { text: 'Thử.' }, 'second'),
    read('Lịch sử quá hạn không trả tin', 'conversations/{{expiredConversation}}/messages', 200, 'owner', bodyCheck(eq('body', empty))),
    read('ID tin quá hạn không còn đọc được', 'conversations/{{expiredConversation}}/messages/{{expiredMessage}}', 404, 'owner'),
    write('Tin quá hạn không còn nhận báo cáo', 'POST', 'conversations/{{expiredConversation}}/messages/{{expiredMessage}}/reports',
      404, { reason: 'spam' }, 'first'),
  ],
  'Chấp nhận phản hồi Lost cấp chat đúng hai bên': [
    decideResponse('lost', 'outsider', 'accept', 200, 'owner', bodyCheck(save('lostChat', 'body.conversationId'))),
    write('Tác giả nhắn người nhặt', 'POST', 'conversations/{{lostChat}}/messages', 201, { text: 'Hẹn trao lại đồ.' }, 'owner',
      bodyCheck(save('lostMessage', 'body.messageId'))),
    read('Người nhặt đọc đúng tin', 'conversations/{{lostChat}}/messages', 200, 'outsider',
      bodyCheck(eq('body.items.length', 1), same('body.items[0].messageId', 'lostMessage'))),
    read('Thành viên khác không đọc chat Lost', 'conversations/{{lostChat}}/messages', 404, 'first'),
  ],
};
