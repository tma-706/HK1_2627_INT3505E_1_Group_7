import { bodyCheck, check, eq, get, read, request, same, save, write } from '../postman.mjs';
import { approveClaim, claimActors, claimPath, claimPost, seedClaimPosts, submitClaim } from '../shared/claim-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, ['main', 'claimNotice'], {
  agedReturns: { firstDue: { hours: 25 }, bothDue: { hours: 49 }, early: { hours: 1 }, finished: { hours: 49, finished: true } },
});
export const setup = () => claimActors;

const inbox = 'me/notifications';
const matches = (key, event = 'returnReminder') =>
  'body.items.filter(item => item.event === ' + JSON.stringify(event) + ' && item.resourceId === ' + get(key) + ')';
const counts = [['firstDueReturn', 1], ['bothDueReturn', 2], ['earlyReturn', 0], ['finishedReturn', 0]];
const waitForInbox = (token, ready) => check(
  'function wait(remaining) {',
  '  pm.sendRequest({ url: pm.variables.replaceIn("{{gateway}}/api/v1/me/notifications"),',
  '    header: { Authorization: "Bearer " + pm.variables.get(' + JSON.stringify(token) + ') } }, (error, response) => {',
  '    if (error || response.code !== 200) throw new Error("Notification inbox unavailable");',
  '    const body = response.json();',
  '    if (' + ready + ') return;',
  '    if (remaining === 0) throw new Error("Worker did not deliver expected notifications");',
  '    setTimeout(() => wait(remaining - 1), 500);',
  '  });',
  '}',
  'wait(30);',
);
const arrived = waitForInbox('first', matches('bothDueReturn') + '.length === 2');
const claimNotices = ['firstNoticeClaim', 'secondNoticeClaim'];

export const cases = {
  'Tác giả nhận và mở đúng từng yêu cầu trên cùng bài': [
    ...submitClaim('claimNotice', 'first', claimNotices[0]),
    ...submitClaim('claimNotice', 'second', claimNotices[1]),
    request('Tác giả nhận một thông báo cho mỗi yêu cầu', 'GET', inbox, 200, {
      token: 'owner', before: waitForInbox('owner', claimNotices.map(key => matches(key, 'newClaim') + '.length === 1').join(' && ')),
      test: bodyCheck(...claimNotices.flatMap(key => {
        const rows = matches(key, 'newClaim');
        return [eq(rows + '.length', 1), same(rows + '[0].postId', 'claimNoticePost'), eq(rows + '[0].read', false)];
      })),
    }),
    ...claimNotices.map(key => read('Tác giả mở chi tiết đúng yêu cầu', claimPath('claimNotice', key), 200, 'owner',
      bodyCheck(same('body.claimId', key)))),
    ...['first', 'second', 'outsider'].map(token => read('Thông báo chỉ đến tác giả', inbox, 200, token,
      bodyCheck(...claimNotices.map(key => eq(matches(key, 'newClaim') + '.length', 0))))),
    read('Người ngoài không xem được chi tiết yêu cầu', claimPath('claimNotice', claimNotices[0]), 404, 'outsider'),
  ],
  'Nhắc trao trả đến đúng người và tin nhắn nằm trong hội thoại': [
    ...approveClaim('main', 'first', 'mainClaim', 'mainChat'),
    write('Tác giả gửi tin nhắn', 'POST', 'conversations/{{mainChat}}/messages', 201,
      { text: 'Hẹn trả ví.' }, 'owner', bodyCheck(save('newMessage', 'body.messageId'))),
    write('Tác giả bắt đầu một lượt trao trả mới', 'POST', claimPost('main') + '/closures', 200,
      { reason: 'returnedViaApp' }, 'owner', bodyCheck(save('freshReturn', 'body.returnRequest.requestId'))),
    request('Đối tác chỉ nhận đúng số nhắc ở từng mốc', 'GET', inbox, 200, {
      token: 'first', before: arrived, test: bodyCheck(
        eq(matches('newMessage', 'newMessage') + '.length', 0),
        ...counts.map(([key, count]) => eq(matches(key) + '.length', count)),
        eq(matches('freshReturn') + '.length', 0),
        'pm.expect(' + matches('bothDueReturn') + '.map(item => item.reminderHours).sort()).to.eql([24, 48]);',
        'pm.expect(' + matches('bothDueReturn') + '.every(item => item.postId === ' + get('bothDuePost') + ')).to.eql(true);'),
    }),
    ...['owner', 'outsider'].map(token => read('Người khác không nhận tin và nhắc của đối tác', inbox, 200, token,
      bodyCheck(eq(matches('newMessage', 'newMessage') + '.length', 0),
        ...counts.map(([key]) => eq(matches(key) + '.length', 0))))),
  ],
  'Cursor thông báo chỉ dùng được với đúng người nhận': [
    read('Lấy trang đầu và cursor', inbox + '?limit=1', 200, 'first',
      bodyCheck(eq('body.items.length', 1), 'pm.expect(body.nextCursor).to.be.a("string").and.not.be.empty;',
        save('firstNotification', 'body.items[0].notificationId'), save('notificationCursor', 'encodeURIComponent(body.nextCursor)'))),
    read('Không dùng được cursor của tài khoản khác', inbox + '?limit=1&cursor={{notificationCursor}}', 400, 'outsider'),
    read('Trang sau trả thông báo khác', inbox + '?limit=1&cursor={{notificationCursor}}', 200, 'first',
      bodyCheck(eq('body.items.length', 1), 'pm.expect(body.items[0].notificationId).not.to.eql(' + get('firstNotification') + ');')),
    read('Khách chưa đăng nhập không xem được thông báo', inbox, 401),
  ],
};
