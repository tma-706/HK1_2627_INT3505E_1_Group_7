// Loaded exclusively in the test container. Keep the actual signature and nonce checks.
import { OAuth2Client } from 'google-auth-library';

if (process.env.LF_GOOGLE_WEB_CLIENT_ID !== 'local-perf-only') throw new Error('Expected test client');
const certs = await (await fetch('http://mailbox:8025/test/certs')).json();
OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => ({ certs });
