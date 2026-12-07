import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';

const maxImageBytes = 10_000_000;

export async function describeUpload(file: File) {
  const bytes = Uint8Array.from(await file.bytes());
  if (!bytes.length || bytes.length > maxImageBytes) throw new Error('Ảnh vượt giới hạn dung lượng.');
  const hash = await digest(CryptoDigestAlgorithm.SHA256, bytes);
  const sha256 = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
  return { contentType: file.type, sizeBytes: bytes.length, sha256 };
}

export async function sendUpload(file: File, grant: { uploadUrl: string; formFields: Record<string, string> },
  signal: AbortSignal) {
  const url = new URL(grant.uploadUrl);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Địa chỉ tải ảnh không hợp lệ.');
  const form = new FormData();
  for (const [key, value] of Object.entries(grant.formFields)) form.append(key, value);
  form.append('file', file);
  return fetch(url.href, { method: 'POST', body: form, signal, redirect: 'error' });
}
