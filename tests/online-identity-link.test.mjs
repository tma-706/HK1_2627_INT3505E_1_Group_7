import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readVerificationToken } from '../apps/mobile/src/features/auth/verification-link.ts';

const token = 'a'.repeat(43);

test('Android opens the default verification link and rejects another app destination', () => {
  assert.equal(readVerificationToken(`campus-lost-found://verify-email#token=${token}`), token);
  assert.equal(readVerificationToken(`campus-lost-found://reset-password#token=${token}`), undefined);
});

test('Android accepts one token in the fragment of the configured HTTPS verification link', () => {
  const previous = process.env.EXPO_PUBLIC_VERIFICATION_LINK_URL;
  const destination = 'https://app.example.test/verify-email';
  process.env.EXPO_PUBLIC_VERIFICATION_LINK_URL = destination;
  try {
    assert.equal(readVerificationToken(`${destination}#token=${token}`), token);
    for (const url of [
      `${destination}?token=${token}`,
      `${destination}#token=${token}&token=${token}`,
      `${destination}#token=short`,
      `https://another.example.test/verify-email#token=${token}`,
      `https://app.example.test/other#token=${token}`,
      `https://guest@app.example.test/verify-email#token=${token}`,
    ]) assert.equal(readVerificationToken(url), undefined);
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_VERIFICATION_LINK_URL;
    else process.env.EXPO_PUBLIC_VERIFICATION_LINK_URL = previous;
  }
});
