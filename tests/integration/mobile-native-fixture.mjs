import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export { randomUUID };
export const getRandomBytes = randomBytes;
export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' };
export const digest = async (_, bytes) => Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer;
export const fetch = (...args) => globalThis.fetch(...args);

// Expo bridge substitutes only. Native password derivation, image tools and system sharing run on the APK.
export function requireNativeModule(name) {
  if (name !== 'OfflinePasswordModule') throw new Error('Unexpected native module ' + name);
  return { derive: async (password, salt) => createHash('sha256').update(salt + ':' + password).digest('hex') };
}

export function openDatabaseSync() {
  const db = new DatabaseSync(':memory:');
  return {
    execSync: sql => db.exec(sql),
    getFirstSync: (sql, ...args) => db.prepare(sql).get(...args) ?? null,
    getAllSync: (sql, ...args) => db.prepare(sql).all(...args),
    runSync: (sql, ...args) => db.prepare(sql).run(...args),
    closeSync: () => db.close(),
    withTransactionSync(operation) {
      db.exec('BEGIN');
      try {
        operation();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

export class Directory {}
const pickedFiles = new Map();
export function setPickedFile(uri, file) { pickedFiles.set(uri, file); }
export function clearPickedFiles() { pickedFiles.clear(); }

export class File {
  constructor(uri) {
    this.picked = pickedFiles.get(uri);
    this.url = this.picked?.url ?? new URL(uri);
  }
  get size() { return this.picked?.reportedSize ?? statSync(this.url).size; }
  async bytes() { return Uint8Array.from(readFileSync(this.url)); }
}
export const Paths = {};
export const ImageManipulator = {};
export const SaveFormat = {};
