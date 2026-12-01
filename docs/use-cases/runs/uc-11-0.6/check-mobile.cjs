const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../../..');
// Install React and react-test-renderer 19.3.0 in an isolated directory and pass its path.
const resolveRenderer = createRequire(path.resolve(process.argv[2], 'package.json'));
const React = resolveRenderer('react');
const { act, create } = resolveRenderer('react-test-renderer');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
process.env.EXPO_PUBLIC_GATEWAY_URL = 'https://gateway.example.test';

const native = Object.fromEntries([
  'ActivityIndicator', 'Button', 'FlatList', 'Image', 'Pressable', 'ScrollView', 'StatusBar', 'Text', 'View',
].map(name => [name, name]));
native.StyleSheet = { create: value => value };

function source(file, imports) {
  const content = fs.readFileSync(path.join(root, file), 'utf8');
  const compiled = ts.transpileModule(content, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const exports = {};
  const read = id => {
    if (id.endsWith('.png')) return id;
    if (Object.hasOwn(imports, id)) return imports[id];
    throw new Error('Unexpected import: ' + id);
  };
  new Function('exports', 'require', 'React', compiled)(exports, read, React);
  return exports;
}

const calls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = (url, options) => new Promise((resolve, reject) => {
  calls.push({ url: new URL(url), signal: options.signal, resolve, reject });
});
const api = source('packages/public-feed/index.ts', {});
const facts = source('apps/mobile/feed-post.ts', {});
const common = {
  react: React, 'react-native': native,
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
  './feed-post': facts,
};
const Feed = source('apps/mobile/Feed.tsx', { ...common, '@lost-found/public-feed': api }).default;

const post = (postId, areaId, photos = []) => ({
  postId, areaId, photos, title: 'Bài ' + postId,
  occurredAt: '2026-12-01T02:40:00Z', publishedAt: '2026-12-01T06:00:00Z',
  description: 'Mô tả công khai', type: 'found', author: { displayName: 'Tên tác giả tổng hợp' },
});
const first = post('first', 'vnu-xuan-thuy', [
  { url: 'https://gateway.example.test/photo/one', altText: 'Ảnh đầu' },
  { url: 'https://gateway.example.test/photo/two', altText: 'Ảnh sau' },
]);
const legacy = post('legacy', 'gym');
const old = post('old', 'unmapped');
const scrolls = [];
const opened = [];
const login = [];
const feedActions = {
  openRegistration() {}, openLogin: () => login.push(true), openPost: id => opened.push(id), pending: false,
};

async function finish(call, body, status = 200) {
  await act(async () => call.resolve(Response.json(body, { status })));
}
function checkQuery(call, cursor = null) {
  assert.equal(call.url.pathname, '/api/v1/posts');
  assert.equal(call.url.searchParams.get('type'), 'found');
  assert.equal(call.url.searchParams.get('cursor'), cursor);
}
function renderedText(node) {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(renderedText).join(' ');
  return node?.children?.map(renderedText).join(' ') ?? '';
}
const textOf = element => renderedText(element.toJSON());

async function main() {
  let feed;
  await act(async () => {
    feed = create(React.createElement(Feed, feedActions), {
      createNodeMock: element => element.type === 'FlatList' ? {
        scrollToOffset: options => scrolls.push(options.offset),
      } : null,
    });
  });
  const list = () => feed.root.findByType('FlatList').props;
  const tab = name => feed.root.findAllByType('Pressable').find(node =>
    node.props.accessibilityRole === 'tab' && node.findByType('Text').props.children === name);
  const findAction = name => feed.root.findAllByType('Pressable').find(node =>
    node.props.accessibilityRole === 'button' && node.findByType('Text').props.children === name);

  assert.equal(findAction('Đăng nhập').props.style.minWidth, 48);
  assert.equal(findAction('Đăng nhập').props.style.minHeight, 48);
  assert.equal(feed.root.findByType('StatusBar').props.barStyle, 'dark-content');
  checkQuery(calls[0]);
  await finish(calls[0], {}, 503);
  assert.match(JSON.stringify(list().ListEmptyComponent.props), /Chưa tải được bảng tin/);
  await act(async () => list().ListEmptyComponent.props.onPress());
  checkQuery(calls[1]);
  await finish(calls[1], { items: [first, legacy], nextCursor: 'next+with?opaque=' });
  assert.deepEqual(list().data.map(item => item.postId), ['first', 'legacy']);
  assert.deepEqual(feed.root.findAllByType('Pressable')
    .filter(node => node.props.accessibilityRole === 'tab')
    .map(node => node.findByType('Text').props.children), ['Bảng tin', 'Đăng bài', 'Thông báo', 'Hồ sơ']);
  for (const name of ['Đăng bài', 'Thông báo', 'Hồ sơ']) await act(async () => tab(name).props.onPress());
  assert.equal(login.length, 3);
  await act(async () => feed.update(React.createElement(Feed, { ...feedActions, logout() {} })));
  await act(async () => tab('Thông báo').props.onPress());
  assert.match(textOf(feed), /Thông báo chưa khả dụng/);
  assert.deepEqual(list().data.map(item => item.postId), ['first', 'legacy']);

  let card;
  await act(async () => { card = create(list().renderItem({ item: first })); });
  assert.equal(card.root.findByType('Image').props.source.uri, first.photos[0].url);
  assert.match(textOf(card), /VNU Xuân Thủy/);
  assert.match(textOf(card), /09:40/);
  assert.doesNotMatch(textOf(card), /Tên tác giả|Mô tả|13:00|photo\/two/);
  await act(async () => card.root.findByType('Pressable').props.onPress());
  assert.deepEqual(opened, ['first']);
  await act(async () => card.update(list().renderItem({ item: legacy })));
  assert.equal(card.root.findAllByType('Image').length, 0);
  assert.match(textOf(card), /Nhà thi đấu/);
  await act(async () => card.update(list().renderItem({ item: old })));
  assert.match(textOf(card), /Khu vực cũ/);

  await act(async () => { list().onEndReached(); list().onEndReached(); });
  checkQuery(calls[2], 'next+with?opaque=');
  assert.equal(calls.length, 3);
  await finish(calls[2], {}, 503);
  assert.match(JSON.stringify(list().ListFooterComponent.props), /Thử tải thêm/);
  await act(async () => list().onEndReached());
  assert.equal(calls.length, 3);
  await act(async () => list().ListFooterComponent.props.onPress());
  checkQuery(calls[3], 'next+with?opaque=');
  await finish(calls[3], { items: [legacy, old], nextCursor: 'following' });
  assert.deepEqual(list().data.map(item => item.postId), ['first', 'legacy', 'old']);

  await act(async () => list().onEndReached());
  checkQuery(calls[4], 'following');
  await finish(calls[4], {}, 400);
  assert.match(JSON.stringify(list().ListFooterComponent.props), /Tải lại bảng tin/);
  await act(async () => list().ListFooterComponent.props.onPress());
  checkQuery(calls[5]);
  await finish(calls[5], { items: [first], nextCursor: 'stale' });

  await act(async () => list().onEndReached());
  checkQuery(calls[6], 'stale');
  await act(async () => { tab('Bảng tin').props.onPress(); list().onRefresh(); });
  assert.equal(calls.length, 8);
  assert.equal(calls[6].signal.aborted, true);
  checkQuery(calls[7]);
  await finish(calls[7], { items: [legacy], nextCursor: 'fresh' });
  await finish(calls[6], { items: [old], nextCursor: null });
  assert.deepEqual(list().data.map(item => item.postId), ['legacy']);
  assert.ok(scrolls.every(offset => offset === 0));

  await act(async () => list().onRefresh());
  checkQuery(calls[8]);
  await act(async () => calls[8].reject(new TypeError('Simulated network failure')));
  assert.match(textOf(feed), /Chưa cập nhật được bảng tin/);
  assert.deepEqual(list().data.map(item => item.postId), ['legacy']);
  await act(async () => findAction('Thử lại').props.onPress());
  checkQuery(calls[9]);
  await finish(calls[9], { items: [], nextCursor: null });
  assert.deepEqual(list().data, []);
  assert.match(JSON.stringify(list().ListEmptyComponent.props), /Chưa có bài nhặt nào/);
  await act(async () => list().onEndReached());
  assert.equal(calls.length, 10);
  await act(async () => { list().onRefresh(); feed.unmount(); card.unmount(); });
  assert.equal(calls[10].signal.aborted, true);
  await finish(calls[10], { items: [first], nextCursor: null });

  const detailReads = [];
  let detailResponse = 'ready';
  let finishDetail;
  const Detail = source('apps/mobile/PostDetail.tsx', {
    ...common,
    './identity-api': { loadPost: async (id, token) => {
      detailReads.push([id, Boolean(token)]);
      if (detailResponse === 'pending') return new Promise(resolve => { finishDetail = resolve; });
      if (detailResponse === 'error') throw new Error('Simulated detail request failure');
      return first;
    } },
    './ProfileFlow': { AuthorAvatar: 'AuthorAvatar' },
  }).default;
  let backPresses = 0;
  const details = { postId: 'first', fromFeed: true, onBack() { backPresses++; }, onLogin() {} };
  let detail;
  await act(async () => { detail = create(React.createElement(Detail, details)); });
  assert.doesNotMatch(textOf(detail), /Mô tả công khai|Về bảng tin/);
  assert.equal(detail.root.findByType('StatusBar').props.barStyle, 'dark-content');
  const back = detail.root.findByProps({ accessibilityLabel: 'Quay lại bảng tin' });
  assert.equal(back.props.style.width, 48);
  assert.equal(back.props.style.height, 48);
  await act(async () => back.props.onPress());
  assert.equal(backPresses, 1);
  assert.doesNotMatch(textOf(detail), /Tên tác giả tổng hợp|Mô tả công khai/);
  await act(async () => detail.update(React.createElement(Detail, { ...details, token: 'synthetic-session' })));
  assert.doesNotMatch(textOf(detail), /Tên tác giả tổng hợp|Mô tả công khai/);
  await act(async () => detail.update(React.createElement(Detail, { ...details, fromFeed: false })));
  assert.match(textOf(detail), /Tên tác giả tổng hợp/);
  assert.match(textOf(detail), /Mô tả công khai/);
  assert.equal(detail.root.findAllByType('StatusBar').length, 0);
  assert.deepEqual(detailReads, [['first', false], ['first', true], ['first', false]]);
  detailResponse = 'pending';
  await act(async () => detail.update(React.createElement(Detail, { ...details, postId: 'unavailable' })));
  assert.ok(detail.root.findByProps({ accessibilityLabel: 'Đang tải chi tiết bài' }));
  assert.ok(detail.root.findByProps({ accessibilityLabel: 'Quay lại bảng tin' }));
  await act(async () => finishDetail(null));
  assert.match(textOf(detail), /Bài không còn khả dụng/);
  assert.ok(detail.root.findByProps({ accessibilityLabel: 'Quay lại bảng tin' }));
  detailResponse = 'error';
  await act(async () => detail.update(React.createElement(Detail, { ...details, postId: 'unreachable' })));
  assert.match(textOf(detail), /Chưa tải được bài/);
  assert.ok(detail.root.findByProps({ accessibilityLabel: 'Quay lại bảng tin' }));
  await act(async () => detail.unmount());
  console.log('UC-11 React checks passed: feed query, cards, retries, cursor recovery, refresh races, screen exit and author display.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => { globalThis.fetch = originalFetch; });
