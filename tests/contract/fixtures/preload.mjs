// Mounted only in the disposable contract stack. Production has no import of this file.
import { createRequire } from 'node:module';
if (process.env.LF_CONTRACT_FIXTURE !== '1' || process.env.PGHOST !== 'db') {
    throw new Error('Contract fixtures require the isolated test database');
}
const original = globalThis.fetch;
globalThis.fetch = (input, options) => original(input === 'https://api.resend.com/emails'
    ? 'http://fixture:8025/emails' : input, options);
const { OAuth2Client } = createRequire('/app/apps/core/package.json')('google-auth-library');
// Keep Google's JWT signature, issuer, audience and expiry verification intact.
// Only the certificate network dependency is replaced by the test issuer's public key.
OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => {
    const response = await original('http://fixture:8025/google/certs');
    if (!response.ok)
        throw new Error('Contract certificate fixture unavailable');
    return { certs: await response.json() };
};
