import { bodyCheck, eq, parallel, parallelCheck, problem, read, request, save, write } from '../postman.mjs';
import { approveClaim, claimActors, claimPost, decideResponse, seedClaimPosts } from '../shared/claim-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, ['found', 'race'], {
  responses: { lost: ['first'] },
});
export const setup = () => claimActors;

const found = 'conversations/{{foundChat}}';
const lost = 'conversations/{{lostChat}}';
const race = 'conversations/{{raceChat}}';
const cancellation = chat => chat + '/match-cancellation';
const cancelled = bodyCheck(eq('body.mode', 'readOnly'), eq('body.canCancelMatch', false),
  eq('body.readOnlyReason', 'matchCancelled'));
const cancel = (chat, token, status = 200, test = status === 200 ? cancelled : undefined) =>
  request('Hủy cặp với quyền của ' + (token ?? 'khách'), 'PUT', cancellation(chat), status, { token, test });

export const cases = {
  'SCN-UC31-01/03/04/05 · Bài nhặt, hủy yêu cầu chờ và giữ chat': [
    ...approveClaim('found', 'first', 'foundClaim', 'foundChat'),
    cancel(found, undefined, 401),
    cancel(found, 'outsider', 404),
    read('Chủ bài có thể hủy', found, 200, 'owner', bodyCheck(eq('body.canCancelMatch', true))),
    write('Lưu tin trước khi hủy', 'POST', found + '/messages', 201, { text: 'Hẹn ở thư viện.' }, 'owner'),
    write('Mở yêu cầu trao trả', 'POST', claimPost('found') + '/closures', 200, { reason: 'returnedViaApp' }, 'owner',
      bodyCheck(save('foundRequest', 'body.returnRequest.requestId'))),
    cancel(found, 'first'),
    ...['owner', 'first'].flatMap(token => [
      read('Hai bên thấy chat chỉ đọc', found, 200, token, cancelled),
      read('Chat còn trong danh sách', 'conversations', 200, token,
        bodyCheck('pm.expect(body.items.some(item => item.conversationId === pm.variables.get("foundChat") && item.readOnlyReason === "matchCancelled")).to.be.true;')),
      read('Hai bên đọc được tin cũ', found + '/messages', 200, token, bodyCheck(eq('body.items.length', 1))),
      write('Khóa gửi sau hủy', 'POST', found + '/messages', 409, { text: 'Tin bị chặn.' }, token, problem('STATE_CONFLICT')),
    ]),
    write('Yêu cầu cũ không còn xác nhận được', 'POST', claimPost('found') + '/return-confirmations', 409,
      { requestId: '{{foundRequest}}' }, 'first', problem('RETURN_CONFIRMATION_CONFLICT')),
    cancel(found, 'owner'),
    ...approveClaim('found', 'second', 'newClaim', 'newChat'),
    read('Chat mới vẫn hoạt động', 'conversations/{{newChat}}', 200, 'second', bodyCheck(eq('body.mode', 'readWrite'))),
    read('Chat cũ vẫn chỉ đọc khi có cặp mới', found, 200, 'owner', cancelled),
  ],
  'SCN-UC31-01 · Người mất hủy cặp trên bài mất': [
    decideResponse('lost', 'first', 'accept', 200, 'owner', bodyCheck(save('lostChat', 'body.conversationId'))),
    cancel(lost, 'owner'),
    read('Người nhặt đọc được hội thoại sau hủy', lost, 200, 'first', cancelled),
  ],
  'SCN-UC31-06 · Hủy cạnh tranh với hoàn tất trao trả': [
    ...approveClaim('race', 'first', 'raceClaim', 'raceChat'),
    write('Mở yêu cầu trước khi chạy đồng thời', 'POST', claimPost('race') + '/closures', 200,
      { reason: 'returnedViaApp' }, 'owner', bodyCheck(save('raceRequest', 'body.returnRequest.requestId'))),
    request('Chỉ hủy hoặc hoàn tất được ghi', 'GET', race, 200, {
      token: 'owner',
      before: parallel([
        { path: cancellation(race), method: 'PUT', token: 'owner' },
        { path: claimPost('race') + '/return-confirmations', method: 'POST', token: 'first',
          body: { requestId: '{{raceRequest}}' } },
      ]),
      test: bodyCheck(parallelCheck([200, 409], eq('body.mode', 'readOnly'),
        'pm.expect(body.readOnlyReason === "matchCancelled").to.eql(replies[0].status === 200);')),
    }),
  ],
};
