import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

export { randomUUID };
export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' };
export const digest = async (_, bytes) => Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer;
export const fetch = (...args) => globalThis.fetch(...args);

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
export const ImageManipulator = {};
export const SaveFormat = {};
