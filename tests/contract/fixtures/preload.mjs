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

// Request-scoped dependency failure, never a stubbed HTTP response. Only mounted
// by the isolated Compose stack; normal requests and worker jobs remain real.
const { AsyncLocalStorage } = await import('node:async_hooks');
const { Server } = await import('node:http');
const faultScope = new AsyncLocalStorage();
const emit = Server.prototype.emit;
Server.prototype.emit = function(event, ...args) {
    if (event !== 'request') return emit.call(this, event, ...args);
    const enabled = args[0].headers['x-contract-db-failure'] === process.env.LF_INTERNAL_SERVICE_TOKEN;
    return faultScope.run(enabled, () => emit.call(this, event, ...args));
};
const { Client } = createRequire('/app/apps/core/package.json')('pg');
const query = Client.prototype.query;
Client.prototype.query = function(...args) {
    if (!faultScope.getStore()) return query.apply(this, args);
    const error = Object.assign(new Error('Isolated contract database dependency failure'), {code:'08006'});
    const callback = args.at(-1);
    if (typeof callback === 'function') { queueMicrotask(() => callback(error)); return; }
    return Promise.reject(error);
};
