// Signing credentials may rotate while the immutable image resource stays the same.
const signingParameters = new Set([
  'x-amz-algorithm', 'x-amz-credential', 'x-amz-date', 'x-amz-expires',
  'x-amz-signedheaders', 'x-amz-signature', 'x-amz-security-token', 'x-amz-content-sha256',
]);

export function previewResource(uri: string): string {
  try {
    const url = new URL(uri);
    if (url.protocol !== 'https:' || url.username || url.password ||
      !Array.from(url.searchParams.keys()).some(key => key.toLowerCase() === 'x-amz-signature')) return uri;
    for (const key of Array.from(url.searchParams.keys())) {
      if (signingParameters.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.href;
  } catch { return uri; }
}
