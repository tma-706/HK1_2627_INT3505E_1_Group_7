import { bodyCheck, check, eq, get, read, request, save, write } from '../postman.mjs';
import { approveClaim, claimActors, claimPost, seedClaimPosts } from '../shared/claim-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, ['main'], {
  agedReturns: { firstDue: { hours: 25 }, bothDue: { hours: 49 }, early: { hours: 1 }, finished: { hours: 49, finished: true } },
});
export const setup = () => claimActors;

const inbox = 'me/notifications';
const matches = (key, event = 'returnReminder') =>
  'body.items.filter(item => item.event === ' + JSON.stringify(event) + ' && item.resourceId === ' + get(key) + ')';
const counts = [['firstDueReturn', 1], ['bothDueReturn', 2], ['earlyReturn', 0], ['finishedReturn', 0]];
const arrived = check(
  'function wait(remaining) {',
  '  pm.sendRequest({ url: pm.variables.replaceIn("{{gateway}}/api/v1/me/notifications"),',
  '    header: { Authorization: "Bearer " + pm.variables.get("first") } }, (error, response) => {',
  '    if (error || response.code !== 200) throw new Error("Notification inbox unavailable");',
  '    const body = response.json();',
  '    if (' + matches('newMessage', 'newMessage') + '.length === 1 && ' + matches('bothDueReturn') + '.length === 2) return;',
  '    if (remaining === 0) throw new Error("Worker did not deliver expected notifications");',
  '    setTimeout(() => wait(remaining - 1), 500);',
  '  });',
  '}',
  'wait(30);',
);

export const cases = {
  'Chat và nhắc trao trả đến đúng người qua Worker': [
    ...approveClaim('main', 'first', 'mainClaim', 'mainChat'),
    write('Tác giả gửi tin nhắn', 'POST', 'conversations/{{mainChat}}/messages', 201,
      { text: 'Hẹn trả ví.' }, 'owner', bodyCheck(save('newMessage', 'body.messageId'))),
    write('Tác giả bắt đầu một lượt trao trả mới', 'POST', claimPost('main') + '/closures', 200,
      { reason: 'returnedViaApp' }, 'owner', bodyCheck(save('freshReturn', 'body.returnRequest.requestId'))),
    request('Đối tác nhận đúng tin và số nhắc ở từng mốc', 'GET', inbox, 200, {
      token: 'first', before: arrived, test: bodyCheck(
        eq(matches('newMessage', 'newMessage') + '[0].read', false),
        ...counts.map(([key, count]) => eq(matches(key) + '.length', count)),
        eq(matches('freshReturn') + '.length', 0),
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
