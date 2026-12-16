const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const Renderer = require('react-test-renderer');
const ts = require('typescript');
const { act } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const root = path.resolve(__dirname, '../../..');
const originalError = console.error;
console.error = (...args) => {
  if (typeof args[0] === 'string' && args[0].startsWith('react-test-renderer is deprecated')) return;
  originalError(...args);
};
const mounted = [];
afterEach(async () => { for (const renderer of mounted.splice(0)) await act(() => renderer.unmount()); });

function modules({ photo, timers } = {}) {
  const cache = new Map();
  function load(relative) {
    const filename = path.join(root, relative);
    if (cache.has(filename)) return cache.get(filename);
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    }}).outputText;
    const localRequire = name => {
      if (name === 'react' || name === 'react/jsx-runtime') return require(name);
      if (name === 'react-native') return { Image: 'Image', Text: 'Text', View: 'View' };
      if (name.endsWith('/MobileUI')) return { Button: 'Button', colors: { error: 'red' } };
      if (name === '../media/image-upload') return { imageFailure: () => undefined };
      if (name === './post-draft-api') return { postDraftApi: () => ({ photo }) };
      if (name.startsWith('.')) {
        const resolved = path.relative(root, path.resolve(path.dirname(filename), name));
        return load(resolved + (fs.existsSync(path.join(root, resolved + '.tsx')) ? '.tsx' : '.ts'));
      }
      throw Error('Unexpected test import: ' + name);
    };
    vm.runInNewContext(code, { exports, require: localRequire, URL, AbortController,
      setTimeout: timers?.set ?? setTimeout, clearTimeout: timers?.clear ?? clearTimeout }, { filename });
    cache.set(filename, exports);
    return exports;
  }
  return load;
}
async function mount(Component, props) {
  let renderer;
  await act(() => { renderer = Renderer.create(React.createElement(Component, props)); });
  mounted.push(renderer);
  return renderer;
}
const uri = token => `https://example.invalid/_media/preview?token=${token}`;

test('opaque token polling retains the loaded image and the full authenticated URL', async () => {
  const Preview = modules()('apps/mobile/src/shared/ui/SignedPreviewImage.tsx').default;
  const props = { resourceKey: 'upload-a:job-a', uri: uri('signed-a') };
  const renderer = await mount(Preview, props);
  const image = renderer.root.findByType('Image');
  for (let n = 0; n < 4; n++) await act(() => renderer.update(React.createElement(Preview, { ...props, uri: uri('signed-' + n) })));
  assert.equal(renderer.root.findByType('Image'), image);
  assert.equal(image.props.source.uri, uri('signed-a'));
  assert.equal(image.props.resourceKey, undefined);
});

test('changing the upload or redaction job loads the actual new image', async () => {
  const Preview = modules()('apps/mobile/src/shared/ui/SignedPreviewImage.tsx').default;
  const renderer = await mount(Preview, { resourceKey: 'upload-a:job-a', uri: uri('first') });
  const first = renderer.root.findByType('Image');
  await act(() => renderer.update(React.createElement(Preview, { resourceKey: 'upload-a:job-b', uri: uri('second') })));
  const second = renderer.root.findByType('Image');
  assert.notEqual(second, first);
  assert.equal(second.props.source.uri, uri('second'));
  await act(() => renderer.update(React.createElement(Preview, { resourceKey: 'upload-b:job-b', uri: uri('third') })));
  assert.notEqual(renderer.root.findByType('Image'), second);
  assert.equal(renderer.root.findByType('Image').props.source.uri, uri('third'));
});

test('a failed request recovers with the latest signed URL without changing the resource identity', async () => {
  const Preview = modules()('apps/mobile/src/shared/ui/SignedPreviewImage.tsx').default;
  const renderer = await mount(Preview, { resourceKey: 'upload-a', uri: uri('expired') });
  const image = renderer.root.findByType('Image');
  await act(() => image.props.onError({ nativeEvent: { error: 'expired' } }));
  await act(() => renderer.update(React.createElement(Preview, { resourceKey: 'upload-a', uri: uri('fresh') })));
  assert.equal(renderer.root.findByType('Image'), image);
  assert.equal(image.props.source.uri, uri('fresh'));
});

test('a URL already rotated before the load error can recover immediately', async () => {
  const Preview = modules()('apps/mobile/src/shared/ui/SignedPreviewImage.tsx').default;
  const renderer = await mount(Preview, { resourceKey: 'upload-a', uri: uri('old') });
  await act(() => renderer.update(React.createElement(Preview, { resourceKey: 'upload-a', uri: uri('latest') })));
  await act(() => renderer.root.findByType('Image').props.onError({ nativeEvent: {} }));
  assert.equal(renderer.root.findByType('Image').props.source.uri, uri('latest'));
});

test('S3 fallback keeps version/query identity while rotating only signing credentials', async () => {
  const load = modules();
  const { previewResource } = load('apps/mobile/src/shared/ui/preview-resource.ts');
  const Preview = load('apps/mobile/src/shared/ui/SignedPreviewImage.tsx').default;
  const aws = (signature, version = 'one') => `https://example.invalid/a.webp?versionId=${version}&X-Amz-Date=20261215&X-Amz-Signature=${signature}`;
  assert.equal(previewResource(aws('a')), previewResource(aws('b')));
  assert.notEqual(previewResource(aws('a')), previewResource(aws('a', 'two')));
  assert.notEqual(previewResource(uri('a')), previewResource(uri('b')));
  assert.equal(previewResource('file:///tmp/a.png'), 'file:///tmp/a.png');
  const renderer = await mount(Preview, { uri: aws('a') });
  const image = renderer.root.findByType('Image');
  await act(() => renderer.update(React.createElement(Preview, { uri: aws('b') })));
  assert.equal(renderer.root.findByType('Image'), image);
  assert.equal(image.props.source.uri, aws('a'));
});

test('DocumentPhotoReview wires upload/job identities through real React polling', async () => {
  let callback;
  let response = { uploadId: 'upload-a', status: 'ready', documentProcessing: {
    jobId: 'job-a', status: 'needsReview', previewUrl: uri('a'), reviewReasons: [],
  }};
  const load = modules({ photo: async () => response,
    timers: { set: fn => { callback = fn; return 1; }, clear: () => {} } });
  const Review = load('apps/mobile/src/features/posts/DocumentPhotoReview.tsx').default;
  const renderer = await mount(Review, { token: 'fake-session', ids: ['upload-a'], onPhotos() {} });
  const image = renderer.root.findByType('Image');
  response = { ...response, documentProcessing: { ...response.documentProcessing, previewUrl: uri('b') } };
  await act(async () => callback());
  assert.equal(renderer.root.findByType('Image'), image);
  assert.equal(image.props.source.uri, uri('a'));
  response = { ...response, documentProcessing: { ...response.documentProcessing, jobId: 'job-b', previewUrl: uri('c') } };
  await act(async () => callback());
  assert.notEqual(renderer.root.findByType('Image'), image);
  assert.equal(renderer.root.findByType('Image').props.source.uri, uri('c'));
});
