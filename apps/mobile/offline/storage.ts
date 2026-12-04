import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { xuanThuyDemoSearchPoints } from '@lost-found/post-rules/geo';
import { demoPosts } from './demo-posts';

export type { DemoPost } from './demo-posts';

let connection: SQLiteDatabase | undefined;

export function offlineDb() {
  if (connection) return connection;
  const db = openDatabaseSync('campus-lost-found.sqlite');
  try {
    db.execSync('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    if (db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version === 0) {
      db.withTransactionSync(() => {
        db.execSync(`
          CREATE TABLE accounts (
            id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
            display_name TEXT NOT NULL DEFAULT 'Thành viên', avatar_uri TEXT
          );
          CREATE TABLE drafts (
            id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id), revision INTEGER NOT NULL,
            data TEXT NOT NULL
          );
          CREATE TABLE media (
            id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id), draft_id TEXT REFERENCES drafts(id),
            original_uri TEXT NOT NULL, uri TEXT NOT NULL, ready INTEGER NOT NULL
          );
          CREATE TABLE reviews (
            draft_id TEXT PRIMARY KEY REFERENCES drafts(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
            data TEXT NOT NULL
          );
          CREATE TABLE posts (
            id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id),
            type TEXT NOT NULL CHECK (type IN ('found', 'lost')), published_at TEXT NOT NULL,
            data TEXT NOT NULL, questions TEXT NOT NULL, location TEXT NOT NULL
          );
          CREATE INDEX posts_by_owner ON posts (owner, type, published_at DESC, id DESC);
          CREATE INDEX posts_by_type ON posts (type, published_at DESC, id DESC);
          CREATE TABLE demo_posts (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        `);
        db.execSync('PRAGMA user_version = 1');
      });
    }
    if (db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version === 1) {
      db.withTransactionSync(() => {
        db.execSync('UPDATE media SET ready = 1 WHERE ready = 0; PRAGMA user_version = 2;');
      });
    }
    if (db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version === 2) {
      db.withTransactionSync(() => {
        const update = "UPDATE demo_posts SET data = json_set(data, '$.searchPoint', json(?)) WHERE id = ?";
        db.runSync(update, JSON.stringify(xuanThuyDemoSearchPoints.library), 'fixture-found-keys');
        db.runSync(update, JSON.stringify(xuanThuyDemoSearchPoints.sports), 'fixture-found-bottle');
        db.execSync('PRAGMA user_version = 3');
      });
    }
    if (db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version === 3) {
      db.withTransactionSync(() => {
        for (const post of demoPosts) {
          db.runSync('INSERT INTO demo_posts (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
            post.postId, JSON.stringify(post));
        }
        db.execSync('PRAGMA user_version = 4');
      });
    }
    if (db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version === 4) {
      db.withTransactionSync(() => {
        db.execSync(`
          CREATE TABLE current_account (
            slot INTEGER PRIMARY KEY CHECK (slot = 1),
            account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
          );
          PRAGMA user_version = 5;
        `);
      });
    }
    connection = db;
    return db;
  } catch (error) {
    db.closeSync();
    throw error;
  }
}
