export const check = (...parts) => parts.join('\n');
export const json = 'const body = pm.response.json();';
export const get = name => 'pm.variables.get(' + JSON.stringify(name) + ')';
export const save = (name, expression) => 'pm.collectionVariables.set(' + JSON.stringify(name) + ', ' + expression + ');';
export const eq = (expression, value) => 'pm.expect(' + expression + ').to.eql(' + JSON.stringify(value) + ');';
export const same = (expression, name) => 'pm.expect(' + expression + ').to.eql(' + get(name) + ');';
export const problem = code => check(json, eq('body.code', code));
export const bodyCheck = (...parts) => check(json, ...parts);
export const variable = name => '{{' + name + '}}';

export function request(name, method, path, status, { token, body, test, before, direct = false } = {}) {
  return {
    name,
    request: {
      method,
      url: direct ? path : '{{gateway}}/api/v1/' + path,
      header: [
        ...(token ? [{ key: 'Authorization', value: 'Bearer ' + variable(token) }] : []),
        ...(body === undefined ? [] : [{ key: 'Content-Type', value: 'application/json' }]),
      ],
      ...(body === undefined ? {} : { body: { mode: 'raw', raw: JSON.stringify(body) } }),
    },
    event: [
      ...(before ? [{ listen: 'prerequest', script: { type: 'text/javascript', exec: before.split('\n') } }] : []),
      { listen: 'test', script: { type: 'text/javascript', exec: [
        'pm.test(' + JSON.stringify(name) + ', () => {',
        'pm.response.to.have.status(' + status + ');',
        ...(direct ? [] : [eq("pm.response.headers.get('Cache-Control')", 'no-store')]),
        test ?? '',
        '});',
      ] } },
    ],
  };
}

export const read = (name, path, status, token, test) => request(name, 'GET', path, status, { token, test });
export const write = (name, method, path, status, body, token, test, before) =>
  request(name, method, path, status, { body, token, test, before });

export function mailbox(email, subject, saveResult) {
  return check(
    'const mailbox = pm.environment.get("mailbox");',
    'function wait(left) {',
    '  pm.sendRequest(mailbox + "/api/v1/messages?limit=100", (error, response) => {',
    '    const mail = !error && response.code === 200 && (response.json().messages || []).find(entry =>',
    '      entry.Subject === ' + JSON.stringify(subject) + ' && entry.To.some(to => to.Address === ' + get(email) + '));',
    '    if (!mail && left > 1) return setTimeout(() => wait(left - 1), 400);',
    '    if (!mail) throw new Error("Test email did not arrive");',
    '    pm.sendRequest(mailbox + "/api/v1/message/" + encodeURIComponent(mail.ID), (error, detail) => {',
    '      if (error || detail.code !== 200) throw new Error("Test email unavailable");',
    '      const message = detail.json().Text;',
    saveResult,
    '    });',
    '  });',
    '}',
    'wait(45);',
  );
}

export function emailLink(email, subject, result, lifetime) {
  return mailbox(email, subject, check(
    'const token = /#token=([A-Za-z0-9_-]{43})(?:\\s|$)/.exec(message);',
    'if (!token || !message.includes(' + JSON.stringify(lifetime) + ')) throw new Error("Invalid test email link or lifetime");',
    'pm.variables.set(' + JSON.stringify(result) + ', token[1]);',
    save(result, 'token[1]'),
  ));
}

// Dispatch all requests before testing their responses in the containing Newman item.
export function parallel(requests) {
  return check(
    'const requests = ' + JSON.stringify(requests) + ';',
    'const expand = value => pm.variables.replaceIn(value);',
    'const replies = [];',
    'requests.forEach(({ path, method, token, body }, index) => {',
    '  pm.sendRequest({',
    '    url: expand("{{gateway}}/api/v1/" + path), method,',
    '    header: { ...(token && { Authorization: "Bearer " + pm.variables.get(token) }), ...(body !== undefined && { "Content-Type": "application/json" }) },',
    '    ...(body !== undefined && { body: { mode: "raw", raw: expand(JSON.stringify(body)) } }),',
    '  }, (error, response) => {',
    '    if (error) throw error;',
    '    replies[index] = { status: response.code, location: response.headers.get("Location"),',
    '      cache: response.headers.get("Cache-Control"), retry: response.headers.get("Retry-After"),',
    '      data: response.code === 204 ? null : response.json() };',
    '    pm.variables.set("parallelReplies", JSON.stringify(replies));',
    '  });',
    '});',
  );
}

export function parallelCheck(statuses, ...checks) {
  return check(
    'const replies = JSON.parse(pm.variables.get("parallelReplies"));',
    eq('replies.map(reply => reply.status).sort((a, b) => a - b)', statuses),
    'replies.forEach(reply => pm.expect(reply.cache).to.eql("no-store"));',
    ...checks,
  );
}
