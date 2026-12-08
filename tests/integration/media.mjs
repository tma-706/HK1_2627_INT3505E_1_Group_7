import { bodyCheck, check, eq, get, read, request, save, variable } from './postman.mjs';

const fields = ['Content-Type', 'x-amz-meta-sha256', 'bucket', 'X-Amz-Algorithm',
  'X-Amz-Credential', 'X-Amz-Date', 'key', 'Policy', 'X-Amz-Signature'];

export function media(scope, path, descriptor, fixture = 'tests/integration/photo.jpg') {
  const grantKey = scope + 'Grant';
  const grant = get(grantKey);
  const id = variable(scope + 'Upload');
  const uploadPath = 'uploads/' + id;
  const createGrant = (name, test) => {
    const step = request(name, 'POST', path, 201, { token: 'memberA', body: descriptor, test });
    step.request.header.push({ key: 'Idempotency-Key', value: '{{run}}-' + scope });
    return step;
  };
  const upload = request('Tải tệp JPEG tổng hợp lên kho HTTPS', 'POST', variable(scope + 'Url'), 204, {
    direct: true,
    test: save(scope + 'Version', "pm.response.headers.get('x-amz-version-id')"),
  });
  upload.request.body = { mode: 'formdata', formdata: [
    ...fields.map(key => ({ key, type: 'text', value: variable(scope + key) })),
    { key: 'file', type: 'file', src: fixture, contentType: 'image/jpeg' },
  ] };
  const confirm = (name, status) => request(name, 'POST', uploadPath + '/confirmations', status, {
    token: 'memberA', body: { objectVersion: variable(scope + 'Version') },
  });
  return [
    createGrant('A xin grant cho ảnh', bodyCheck(
      'pm.expect(body.uploadUrl.startsWith(' + get('mediaOrigin') + ' + "/")).to.eql(true);',
      save(grantKey, 'JSON.stringify(body)'), save(scope + 'Upload', 'body.uploadId'),
      save(scope + 'Url', 'body.uploadUrl'),
      ...fields.map(key => save(scope + key, 'body.formFields[' + JSON.stringify(key) + ']')))),
    createGrant('Xin lại với cùng khóa trả đúng grant', bodyCheck('pm.expect(body).to.eql(JSON.parse(' + grant + '));')),
    upload,
    confirm('A xác nhận ảnh để Worker xử lý', 202),
    confirm('Xác nhận lặp trả trạng thái hiện có', 200),
    request('Worker hoàn tất xử lý ảnh', 'GET', uploadPath, 200, {
      token: 'memberA',
      before: check(
        'function wait(left) {',
        '  pm.sendRequest({url: ' + get('gateway') + ' + "/api/v1/uploads/" + ' + get(scope + 'Upload') + ',',
        '    header: {Authorization: "Bearer " + ' + get('memberA') + '}}, (error, response) => {',
        '    if (error || response.code !== 200) throw new Error("Cannot poll upload status");',
        '    if (left > 1 && response.json().status === "processing") setTimeout(() => wait(left - 1), 350);',
        '  });',
        '}',
        'wait(50);',
      ),
      test: bodyCheck(eq('body.status', 'ready')),
    }),
    read('B không đọc được upload riêng của A', uploadPath, 404, 'memberB'),
  ];
}

export const image = (name, url, mime = 'image/webp') => request(name, 'GET', url, 200, {
  direct: true,
  test: eq("pm.response.headers.get('Content-Type').split(';')[0]", mime),
});
