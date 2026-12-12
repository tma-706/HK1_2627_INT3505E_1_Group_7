import { api } from '../http.js';

export function avatarUrl(origin: string, id: string) {
  return `${origin}${api}/avatars/${id}`;
}
