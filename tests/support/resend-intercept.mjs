// Loaded only by the test Compose overlay. Email requests cannot reach Resend.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (input, options) =>
  fetchOriginal(input === 'https://api.resend.com/emails' ? 'http://mailbox:8025/emails' : input, options);
