import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const project = 'lf-contract-' + randomBytes(6).toString('hex');
assert.match(project, /^lf-contract-[a-f0-9]{12}$/);
const evidence = join(root, '.local/contract/http', project);
mkdirSync(evidence, { recursive: true });
async function port() { const s = createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }
const [gatewayPort, mediaPort, fixturePort] = await Promise.all([port(), port(), port()]);
assert.equal(new Set([gatewayPort, mediaPort, fixturePort]).size, 3, 'Test ports must be distinct');
const secret = randomBytes(32).toString('hex');
const keys = join(evidence, 'keys');
mkdirSync(keys);
const envFile = join(evidence, 'stack.env');
writeFileSync(envFile, `CONTRACT_SECRET=${secret}\nCONTRACT_KEYS_DIR=${keys.replaceAll('\\', '/')}\nCONTRACT_GATEWAY_PORT=${gatewayPort}\nCONTRACT_MEDIA_PORT=${mediaPort}\nCONTRACT_FIXTURE_PORT=${fixturePort}\n`, { mode: 0o600 });
const env = { ...process.env, COMPOSE_PROJECT_NAME: project, MSYS_NO_PATHCONV: '1' };
// Avoid inheriting production Compose options or database/provider configuration.
delete env.COMPOSE_FILE;
delete env.COMPOSE_PROFILES;
delete env.DOCKER_HOST;
delete env.DOCKER_CONTEXT;
for (const name of Object.keys(env)) if (name.startsWith('CONTRACT_')) delete env[name];
const compose = ['compose', '--project-name', project, '--env-file', envFile, '-f', join(root, 'tests/contract/stack/compose.yaml')];
function run(cmd, args, extra = {}) { const r = spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit', shell: false, ...extra }); if (r.error)
    throw r.error; return r.status ?? 1; }
const openssl = process.platform === 'win32' && existsSync('C:/Program Files/Git/usr/bin/openssl.exe') ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
assert.equal(run(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=Contract test only',
    '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost,DNS:fixture', '-keyout', join(keys, 'key.pem'), '-out', join(keys, 'cert.pem')], { stdio: 'ignore' }), 0);
const manifest = join(evidence, 'manifest.json');
writeFileSync(manifest, JSON.stringify({ project, compose, gateway: `https://127.0.0.1:${gatewayPort}`, media: `https://127.0.0.1:${mediaPort}`,
    fixture: `http://127.0.0.1:${fixturePort}`, secret, evidence }), { mode: 0o600 });
console.log(`Disposable HTTP contract stack: ${project}`);
let status = 1;
let started = false;
let failure;
let localEngine = false;
try {
    const inspected = spawnSync('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'], {cwd:root,env,encoding:'utf8'});
    if(inspected.error)throw inspected.error;
    assert.equal(inspected.status,0,'Cannot inspect Docker context');
    const endpoint=JSON.parse(inspected.stdout.trim());
    assert.match(endpoint,/^(unix|npipe):\/\//,'HTTP contract stack requires a local Docker engine');
    localEngine = true;
    if (run('docker', ['info'], { stdio: 'ignore' }) !== 0)
        throw new Error('Start Docker Desktop/Linux containers before HTTP contract tests');
    assert.equal(run('docker', [...compose, 'config', '--quiet']), 0, 'Invalid isolated Compose stack');
    assert.equal(run('docker', [...compose, 'up', '-d', '--build', '--wait', '--wait-timeout', '180']), 0, 'Test stack failed to start');
    started = true;
    status = run(process.execPath, [join(root, 'tests/contract/http.mjs')], {
        env: { ...env, LF_CONTRACT_MANIFEST: manifest, NODE_EXTRA_CA_CERTS: join(keys, 'cert.pem') },
    });
}
catch (error) {
    failure = error.message.replaceAll(secret, '[redacted]');
    console.error(failure);
}
finally {
    // Only this randomly named test project is ever stopped or removed.
    assert.match(project, /^lf-contract-[a-f0-9]{12}$/);
    assert.equal(dirname(resolve(evidence)), resolve(root, '.local/contract/http'));
    if (status !== 0 && localEngine) {
        const logs = spawnSync('docker', [...compose, 'logs', '--no-color', '--tail', '45', 'worker', 'core', 'fixture'], { cwd: root, env, encoding: 'utf8' });
        const safe = ((logs.stdout ?? '') + (logs.stderr ?? '')).replaceAll(secret, '[redacted]');
        writeFileSync(join(evidence, 'startup.log'), safe);
        console.error(safe);
    }
    const cleanup = localEngine ? run('docker', [...compose, 'down', '--volumes', '--remove-orphans', '--timeout', '10']) : 0;
    if (cleanup)
        status = 1;
    writeFileSync(join(evidence, 'infrastructure.json'), JSON.stringify({ project, started, cleanupExitCode: cleanup, exitCode: status, failure }, null, 2));
    if (!existsSync(join(evidence, 'summary.json'))) {
        writeFileSync(join(evidence, 'summary.json'), JSON.stringify({ pass: false, infrastructureFailure: true, failure: failure ?? 'HTTP suite terminated before writing its report' }, null, 2));
        writeFileSync(join(evidence, 'summary.md'), '# Functional HTTP contract\n\nFAIL: test infrastructure or suite startup. See infrastructure.json and the CI job log.\n');
    }
    console.log(`Evidence directory: ${evidence}`);
}
process.exitCode = status;
