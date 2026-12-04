import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { UploadStatus } from '../found-post-api';
import { offlineDb } from './storage';
import { sessionOwner } from './session';

export type MediaRow = { id: string; owner: string; draft_id: string | null; original_uri: string; uri: string; ready: number };

function photoFile() {
  const directory = new Directory(Paths.document, 'offline-media');
  directory.create({ idempotent: true, intermediates: true });
  return new File(directory, randomUUID() + '.jpg');
}

export function mediaView(photo: MediaRow): UploadStatus {
  return {
    uploadId: photo.id, status: 'ready',
    updatedAt: new Date().toISOString(), previewUrl: photo.uri, failureCode: null,
    redactionMode: null,
  };
}

export async function saveLocalPhoto(token: string, draftId: string | null, uri: string, signal: AbortSignal) {
  const owner = sessionOwner(token);
  if (!owner) throw new Error('Hãy đăng nhập lại.');
  const db = offlineDb();
  const draft = draftId ? db.getFirstSync(
    'SELECT id FROM drafts WHERE id = ? AND owner = ?', draftId, owner,
  ) : null;
  if (draftId && !draft) throw new Error('Không tìm thấy bản nháp.');
  const context = ImageManipulator.manipulate(uri, { maxWidth: 1024, maxHeight: 1024 });
  try {
    const image = await context.renderAsync();
    try {
      const result = await image.saveAsync({ compress: 0.86, format: SaveFormat.JPEG });
      const temporary = new File(result.uri);
      try {
        if (signal.aborted || sessionOwner(token) !== owner) throw new Error('Đã dừng lưu ảnh.');
        const file = photoFile();
        temporary.copy(file);
        const photo: MediaRow = { id: randomUUID(), owner, draft_id: draftId, original_uri: file.uri, uri: file.uri,
          ready: 1 };
        try {
          db.runSync('INSERT INTO media VALUES (?, ?, ?, ?, ?, ?)', photo.id, owner, draftId, file.uri, file.uri, photo.ready);
        } catch (error) {
          file.delete();
          throw error;
        }
        return mediaView(photo);
      } finally {
        temporary.delete();
      }
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}
