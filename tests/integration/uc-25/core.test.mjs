import { bodyCheck, eq, problem, read, same, save, write } from '../postman.mjs';
import { member } from '../shared/identity-requests.mjs';
import { found, questions, prepareRedactionDraft, publishFound, submitClaim } from '../shared/publication-requests.mjs';

export const setup = descriptor => [
  ...member('emailA', 'memberA'),
  ...member('emailB', 'memberB'),
  prepareRedactionDraft,
  ...publishFound(descriptor),
];

export const cases = {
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
    'Gợi ý trên bài đã đăng tôn trọng quyền và khóa câu hỏi': [
      write('Tác giả lấy câu mẫu trên bài đã đăng', 'POST', found + '/verification-question-suggestions',
        200, undefined, 'memberA', bodyCheck(eq('body.source', 'categoryTemplate'))),
      read('Bộ câu hỏi đang dùng không thay đổi', questions, 200, 'memberA', bodyCheck(eq('body.questions[0].text', 'Màu gì?'))),
      write('Người ngoài bị từ chối', 'POST', found + '/verification-question-suggestions', 404, undefined, 'memberB'),
      ...submitClaim,
      write('Bài đã có claim từ chối lấy gợi ý', 'POST', found + '/verification-question-suggestions', 409, undefined, 'memberA',
        problem('VERIFICATION_QUESTIONS_LOCKED')),
    ],
};
