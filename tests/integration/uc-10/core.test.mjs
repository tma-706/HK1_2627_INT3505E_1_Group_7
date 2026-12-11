import { bodyCheck, eq, get, parallel, parallelCheck, problem, read, request, same, save, write } from '../postman.mjs';
import { approveClaim, claimActors, claimPost, decideResponse, seedClaimPosts } from '../shared/claim-requests.mjs';
import { credentials, sessions } from '../shared/identity-requests.mjs';

export const seed = (run, password) => seedClaimPosts(run, password, ['ordinary', 'confirm', 'cancel', 'race', 'dispute'], {
  reviewer: true, responses: { lost: ['first'] },
  agedReturns: { beforeExpiry: { hours: 71.98 }, expired: { hours: 72 }, beforeReview: { hours: 167.98 }, reviewable: { hours: 168 } },
  closedPosts: { hidden: 'hidden', removed: 'removed', overdue: 'visible' },
});

const closures = key => claimPost(key) + '/closures';
const reopen = key => claimPost(key) + '/reopenings';
const confirmations = key => claimPost(key) + '/return-confirmations';
const returnPath = key => claimPost(key) + '/return-requests/{{' + key + 'Return}}';
const cancellation = key => returnPath(key) + '/my-cancellation';
const start = (key, token = 'owner') => write('Mở yêu cầu trao trả', 'POST', closures(key), 200,
  { reason: 'returnedViaApp' }, token, bodyCheck(eq('body.status', 'pendingReturnConfirmation'),
    'pm.expect(body.returnRequest.requestId).to.match(/^[a-f0-9-]{36}$/);', save(key + 'Return', 'body.returnRequest.requestId')));
const confirmBody = key => ({ requestId: '{{' + key + 'Return}}' });
const confirm = (key, token, code = 200) => write('Xác nhận trao trả', 'POST', confirmations(key), code,
  confirmBody(key), token, code === 200 ? bodyCheck(eq('body.status', 'returned')) : problem('RETURN_CONFIRMATION_CONFLICT'));
const cancel = (key, token, agreed, status) => write('Thay đổi đồng ý hủy trao trả', 'PUT', cancellation(key), 200,
  { agreed }, token, bodyCheck(eq('body.status', status)));
const queue = 'admin/return-reviews';
const queued = (key, expected) => 'pm.expect(body.items.some(item => item.requestId === ' + get(key + 'Return') + ')).to.eql(' + expected + ');';

export const setup = () => [
  ...claimActors,
  write('Admin xét duyệt đăng nhập', 'POST', sessions, 200, credentials('emailReviewer'), undefined,
    bodyCheck(eq('body.role', 'admin'), save('reviewer', 'body.accessToken'))),
];

export const cases = {
  'Đóng thông thường, mở lại và kiểm điều kiện theo trạng thái': [
    write('Lý do đóng sai bị từ chối', 'POST', closures('ordinary'), 400, { reason: 'unsupported' }, 'owner'),
    ...['noLongerNeeded', 'postedByMistake', 'resolvedElsewhere'].flatMap(reason => [
      write('Người ngoài quyền không đóng được bài', 'POST', closures('ordinary'), 404, { reason }, 'first'),
      write('Tác giả đóng bài', 'POST', closures('ordinary'), 200, { reason }, 'owner', bodyCheck(eq('body.status', 'closed'))),
      write('Bài đã đóng không nhận lệnh đóng mới', 'POST', closures('ordinary'), 409, { reason }, 'owner'),
      write('Người ngoài quyền không mở lại được bài', 'POST', reopen('ordinary'), 404, undefined, 'first'),
      write('Tác giả mở lại bài trong thời hạn', 'POST', reopen('ordinary'), 200, undefined, 'owner', bodyCheck(eq('body.status', 'open'))),
    ]),
    ...['hidden', 'removed', 'overdue'].map(key => write('Từ chối mở lại bài ' + key, 'POST', reopen(key), 409, undefined, 'owner')),
  ],
  'Hai bên xác nhận trao trả Found và khóa ghi hội thoại': [
    ...approveClaim('confirm', 'first', 'confirmClaim', 'confirmChat'),
    start('confirm'),
    read('Người nhặt đã gửi xác nhận đầu tiên', returnPath('confirm'), 200, 'owner',
      bodyCheck(eq('body.viewerItemRole', 'finder'), eq('body.viewerRole', 'initiator'), eq('body.canConfirm', false))),
    read('Người mất được xác nhận đã nhận đồ', returnPath('confirm'), 200, 'first',
      bodyCheck(eq('body.viewerItemRole', 'owner'), eq('body.viewerRole', 'counterpart'), eq('body.canConfirm', true))),
    read('Người ngoài không đọc được yêu cầu', returnPath('confirm'), 404, 'outsider'),
    confirm('confirm', 'owner', 409),
    confirm('confirm', 'first'),
    read('Tác giả thấy yêu cầu đã hoàn tất', returnPath('confirm'), 200, 'owner', bodyCheck(eq('body.status', 'confirmed'))),
    read('Hội thoại chuyển sang chỉ đọc', 'conversations/{{confirmChat}}', 200, 'owner', bodyCheck(eq('body.mode', 'readOnly'))),
  ],
  'Thời hạn xác nhận và điều kiện vào hàng đợi xét duyệt': [
    read('Trước hạn, đối tác còn được xác nhận', returnPath('beforeExpiry'), 200, 'first', bodyCheck(eq('body.canConfirm', true))),
    confirm('expired', 'first', 409),
    read('Hết hạn vẫn chờ nhưng không thể xác nhận', returnPath('expired'), 200, 'first',
      bodyCheck(eq('body.status', 'pending'), eq('body.confirmationExpired', true))),
    read('Thành viên không có quyền truy cập hàng đợi', queue, 403, 'owner'),
    read('Admin thấy yêu cầu đến hạn xét duyệt', queue, 200, 'reviewer',
      bodyCheck(queued('beforeReview', false), queued('reviewable', true))),
  ],
  'Hai bên đồng ý hủy và cạnh tranh giữa hủy với xác nhận': [
    ...approveClaim('cancel', 'first', 'cancelClaim', 'cancelChat'),
    start('cancel', 'first'),
    cancel('cancel', 'owner', false, 'pendingReturnConfirmation'),
    cancel('cancel', 'first', true, 'pendingReturnConfirmation'),
    read('Một bên đồng ý chưa thể hủy', returnPath('cancel'), 200, 'owner',
      bodyCheck(eq('body.status', 'pending'), eq('body.myCancellationConsent', false), eq('body.otherCancellationConsent', true))),
    cancel('cancel', 'owner', true, 'open'),
    read('Hai bên đã hủy yêu cầu', returnPath('cancel'), 200, 'owner', bodyCheck(eq('body.status', 'cancelled'))),
    confirm('cancel', 'owner', 409),
    ...approveClaim('race', 'first', 'raceClaim', 'raceChat'),
    start('race'),
    cancel('race', 'owner', true, 'pendingReturnConfirmation'),
    request('Xác nhận và đồng ý hủy đến đồng thời', 'GET', returnPath('race'), 200, {
      token: 'first',
      before: parallel([
        { path: confirmations('race'), method: 'POST', token: 'first', body: confirmBody('race') },
        { path: cancellation('race'), method: 'PUT', token: 'first', body: { agreed: true } },
      ]),
      test: bodyCheck(parallelCheck([200, 409], save('expectedPost', 'replies[0].status === 200 ? "returned" : "open"')),
        'pm.expect(body.status).to.eql(replies[0].status === 200 ? "confirmed" : "cancelled");'),
    }),
    read('Bài chỉ có một kết quả cuối', 'me/posts/{{racePost}}', 200, 'owner',
      bodyCheck(same('body.status', 'expectedPost'), eq('body.returnActions.activeReturnRequestId', null))),
  ],
  'Báo tranh chấp, đọc biên nhận và thấy ngay trong hàng đợi': [
    ...approveClaim('dispute', 'first', 'disputeClaim', 'disputeChat'),
    start('dispute'),
    read('Yêu cầu mới chưa vào hàng đợi trước khi báo cáo', queue, 200, 'reviewer', bodyCheck(queued('dispute', false))),
    write('Tác giả báo tranh chấp', 'POST', claimPost('dispute') + '/reports', 201,
      { reason: 'other', returnRequestId: '{{disputeReturn}}', note: 'Chưa nhận được đồ.' }, 'owner',
      bodyCheck(save('receiptPath', 'pm.response.headers.get("Location").slice("/api/v1/".length)'), save('receiptBody', 'JSON.stringify(body)'))),
    read('Tác giả đọc lại biên nhận', '{{receiptPath}}', 200, 'owner', bodyCheck('pm.expect(body).to.eql(JSON.parse(' + get('receiptBody') + '));')),
    read('Đối tác không đọc biên nhận của tác giả', '{{receiptPath}}', 404, 'first'),
    read('Yêu cầu không thuộc bài khác', claimPost('ordinary') + '/return-requests/{{disputeReturn}}', 404, 'owner'),
    ...[['ordinary', 'owner', 404], ['dispute', 'owner', 409], ['dispute', 'outsider', 404]].map(([key, token, code]) =>
      write('Từ chối báo cáo sai bài, trùng hoặc ngoài quyền', 'POST', claimPost(key) + '/reports', code,
        { reason: 'other', returnRequestId: '{{disputeReturn}}' }, token)),
    read('Tranh chấp được đưa vào hàng đợi', queue, 200, 'reviewer', bodyCheck(queued('dispute', true))),
    read('Tranh chấp không tự hoàn tất trao trả', returnPath('dispute'), 200, 'first', bodyCheck(eq('body.status', 'pending'))),
  ],
  'Trao trả Lost sau khi chấp nhận phản hồi': [
    decideResponse('lost', 'first', 'accept', 200, 'owner', bodyCheck(save('lostChat', 'body.conversationId'))),
    read('Người nhặt đủ quyền bắt đầu trao trả', 'conversations/{{lostChat}}', 200, 'first',
      bodyCheck(eq('body.returnActions.canStartReturn', true))),
    write('Người ngoài không bắt đầu trao trả', 'POST', closures('lost'), 404, { reason: 'returnedViaApp' }, 'outsider'),
    start('lost', 'first'),
    read('Người nhặt là bên bắt đầu', returnPath('lost'), 200, 'first',
      bodyCheck(eq('body.viewerRole', 'initiator'), eq('body.viewerItemRole', 'finder'))),
    read('Người mất là bên xác nhận', returnPath('lost'), 200, 'owner',
      bodyCheck(eq('body.viewerRole', 'counterpart'), eq('body.viewerItemRole', 'owner'))),
    confirm('lost', 'owner'),
    read('Chat của bài Lost đã trả chỉ đọc', 'conversations/{{lostChat}}', 200, 'owner', bodyCheck(eq('body.mode', 'readOnly'))),
    write('Bài đã trao trả không thể mở lại', 'POST', reopen('lost'), 409, undefined, 'owner'),
  ],
};
