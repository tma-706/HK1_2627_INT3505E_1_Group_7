import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewResource } from '../../../apps/mobile/src/shared/ui/preview-resource.ts';

test('polling may rotate signed credentials without replacing the preview bitmap', () => {
  const first = 'https://media.test/masked/job1.webp?X-Amz-Signature=old&X-Amz-Date=20261212T100000Z&X-Amz-Expires=300&versionId=v1';
  const next = 'https://media.test/masked/job1.webp?versionId=v1&X-Amz-Signature=new&X-Amz-Date=20261212T100002Z&X-Amz-Expires=300';
  assert.equal(previewResource(first), previewResource(next));
  assert.notEqual(previewResource(first), previewResource(next.replace('job1.webp', 'job2.webp')));
  assert.notEqual(previewResource(first), previewResource(next.replace('versionId=v1', 'versionId=v2')));
  assert.notEqual(previewResource(first), previewResource(next.replace('media.test', 'other.test')));
  assert.ok(first.includes('X-Amz-Signature=old')); // Actual request URL remains intact.
});

test('unsigned or semantically different URLs remain distinct', () => {
  for (const uri of ['not a URL', 'file:///photo.jpg', 'https://media.test/p.webp?token=one']) {
    assert.equal(previewResource(uri), uri);
  }
  assert.notEqual(previewResource('https://media.test/p.webp?token=one'), previewResource('https://media.test/p.webp?token=two'));
  assert.notEqual(previewResource('https://media.test/p.webp?X-Amz-Signature=x&width=100'),
    previewResource('https://media.test/p.webp?X-Amz-Signature=y&width=200'));
});
