import { gatewayMode, gatewayOrigin } from './identity-api';

export function displayablePhoto(uri: string | null | undefined): uri is string {
  if (!uri) return false;
  if (uri.startsWith('file:///') || /^asset:\/demo-posts\/[a-z0-9-]+\.jpg$/.test(uri)) return true;
  if (gatewayMode !== 'https') return false;
  try {
    const url = new URL(uri);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    return (url.origin === gatewayOrigin && (url.pathname.startsWith('/api/v1/') ||
      (url.pathname === '/_media/preview' && Boolean(url.searchParams.get('token'))))) ||
      (/^\/(?:[^/]+\/)?renditions\/posts\//.test(url.pathname) && url.searchParams.has('X-Amz-Signature'));
  } catch {
    return false;
  }
}
