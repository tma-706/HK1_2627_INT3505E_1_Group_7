export const gatewayOrigin = process.env.EXPO_PUBLIC_GATEWAY_URL?.trim().replace(/\/$/, '') ?? '';
const apiBase = gatewayOrigin + '/api/v1/';

export function gateway(path: string) {
  if (!/^https:\/\/[^/?#@\\\s]+$/i.test(gatewayOrigin)) {
    throw new Error('Gateway HTTPS chưa được cấu hình.');
  }
  return apiBase + path;
}

export function gatewayFetch(url: string, options?: RequestInit) {
  if (!url.startsWith(gateway(''))) {
    return Promise.reject(new Error('Địa chỉ API không hợp lệ.'));
  }
  return import('expo/fetch').then(({ fetch }) => fetch(url, { ...options, redirect: 'error' }));
}
