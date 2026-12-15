import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const { LF_MATCHING_ORIGIN: origin, LF_MATCHING_TOKEN: token } = process.env;
const gallery = process.argv.includes('--lost');
const run = () => gallery ? import('./test-matching-gallery.mjs') : import('./test-matching-scenarios.mjs');
if ((!gallery && !process.argv.includes('--live')) || origin || token) {
  await run();
} else {
  const snapshots = '.local/siglip2/hf-cache/models--google--siglip2-base-patch16-224/snapshots';
  const pinnedSnapshot = '75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2';
  const base = resolve(process.env.LF_MATCHING_TEST_MODEL || join(snapshots, pinnedSnapshot));
  const adapter = resolve(process.env.LF_MATCHING_TEST_ADAPTER ||
    '.local/siglip2/runs/run1_image_text/best_checkpoint');
  const pythonPaths = process.platform === 'win32'
    ? ['notebooks/.venv/Scripts/python.exe', '.venv/Scripts/python.exe']
    : ['notebooks/.venv/bin/python', '.venv/bin/python'];
  const python = process.env.LF_MATCHING_TEST_PYTHON || pythonPaths.find(path => existsSync(path)) || 'python';
  for (const path of [base, adapter]) {
    if (!existsSync(path) || !readdirSync(path).length) throw new Error(`SigLIP 2 checkpoint missing: ${path}`);
  }

  const localToken = randomBytes(24).toString('hex');
  const service = spawn(python, [
    '-B', 'notebooks/siglip2_matching_service.py', '--model-path', base, '--adapter-path', adapter,
    '--host', '127.0.0.1', '--port', '0', '--device', 'cpu', '--exit-on-stdin-close',
  ], {
    env: { ...process.env, LF_MATCHING_TOKEN: localToken, HF_HUB_OFFLINE: '1',
      OMP_NUM_THREADS: process.env.OMP_NUM_THREADS || '4' },
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const exited = new Promise(resolveExit => service.once('close', resolveExit));
  const lines = createInterface({ input: service.stdout });
  const ready = new Promise((resolvePort, reject) => {
    service.once('error', reject);
    service.once('exit', (code, signal) => reject(new Error(`SigLIP 2 exited before ready (${signal ?? code})`)));
    lines.on('line', line => {
      const match = /^SigLIP 2 matcher ready at 127\.0\.0\.1:(\d+) on /.exec(line);
      if (match) resolvePort(match[1]);
    });
  });
  let timeout;
  try {
    const port = await Promise.race([ready, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('SigLIP 2 did not start within 60 seconds')), 60_000);
    })]);
    clearTimeout(timeout);
    process.env.LF_MATCHING_ORIGIN = `http://127.0.0.1:${port}`;
    process.env.LF_MATCHING_TOKEN = localToken;
    await run();
  } finally {
    clearTimeout(timeout);
    lines.close();
    if (service.exitCode === null && service.signalCode === null) {
      service.stdin.on('error', () => {});
      service.stdin.end();
      const stopTimeout = setTimeout(() => service.kill(), 5_000);
      await exited;
      clearTimeout(stopTimeout);
    }
  }
}
