import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export { randomUUID };
export const getRandomBytes = randomBytes;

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
export class File {}
export const Paths = {};
export const ImageManipulator = {};
export const SaveFormat = {};
