export function readVerificationToken(value: string) {
  try {
    const received = new URL(value.trim());
    const expected = new URL(process.env.EXPO_PUBLIC_VERIFICATION_LINK_URL ?? 'campus-lost-found://verify-email');
    if (received.origin !== expected.origin || received.protocol !== expected.protocol || received.host !== expected.host
      || received.pathname !== expected.pathname || received.username || received.password || received.search) return;
    const tokens = new URLSearchParams(received.hash.slice(1)).getAll('token');
    if (tokens.length === 1 && /^[a-zA-Z0-9_-]{43}$/.test(tokens[0])) return tokens[0];
  } catch {
    return;
  }
}
