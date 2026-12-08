import { bodyCheck, check, eq, parallel, parallelCheck, problem, read, request, same, save, write } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { found, questions, question, answer, projection, publishFound } from '../shared/publication-requests.mjs';

export const setup = descriptor => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
  ...publishFound(descriptor),
];

export const cases = {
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
    'SCN-UC07-04 · Cạnh tranh sửa câu hỏi và ghi claim với bộ cũ': [
      request('Chỉ một trong sửa câu hỏi và claim với bộ cũ thành công', 'GET', questions, 200, {
        token: 'memberA',
        before: parallel([
          { path: questions, method: 'PUT', token: 'memberA', body: { questions: ['Dấu hiệu mới?'] } },
          { path: found + '/claims', method: 'POST', token: 'memberB', body: answer },
        ]),
        test: bodyCheck(
          'const replies = JSON.parse(pm.variables.get("parallelReplies"));',
          'const claimWon = replies[1].status === 201;',
          'pm.expect(replies.map(reply => reply.status)).to.eql(claimWon ? [409, 201] : [200, 422]);',
          'if (claimWon) { ' + check(save('racingClaim', 'replies[1].data.claimId'),
            same('body.questions[0].questionId', 'questionId')) + ' } else { ' +
            check(eq('body.questions[0].text', 'Dấu hiệu mới?'), save('questionId', 'body.questions[0].questionId')) + ' }',
          save('claimWon', 'claimWon ? "yes" : "no"')),
      }),
      request('B đọc được đúng claim thắng cuộc hoặc gửi với bộ câu hỏi mới', 'GET', 'me/claims?role=sent', 200, {
        token: 'memberB',
        before: 'if (pm.variables.get("claimWon") === "no") {\n' +
          parallel([{ path: found + '/claims', method: 'POST', token: 'memberB', body: answer }]) + '\n}',
        test: bodyCheck('if (pm.variables.get("claimWon") === "no") { ' +
          parallelCheck([201], save('racingClaim', 'replies[0].data.claimId')) + ' }',
          eq('body.items.length', 1), same('body.items[0].claimId', 'racingClaim')),
      }),
    ],
    'Khóa chỉnh sửa sau claim đầu tiên': [
      write('A bị chặn sửa câu hỏi', 'PUT', questions, 409, { questions: ['Câu thay mới?'] },
        'memberA', problem('VERIFICATION_QUESTIONS_LOCKED')),
      read('Câu hỏi cũ còn nguyên', questions, 200, 'memberA', bodyCheck(same('body.questions[0].questionId', 'questionId'))),
    ],
};
