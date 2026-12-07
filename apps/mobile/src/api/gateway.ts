const apiPrefix = '/api/v1/';
export let gatewayOrigin: string;
export const gatewayReadTimeoutMs = 75_000;

export function configureGateway(origin?: string) {
  if (!origin || !/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
    throw new Error('EXPO_PUBLIC_GATEWAY_URL phải là địa chỉ HTTPS của Core.');
  }
  gatewayOrigin = new URL(origin).origin;
}

export function gateway(path: string) {
  if (!gatewayOrigin) throw new Error('Chưa cấu hình địa chỉ HTTPS của Core.');
  return gatewayOrigin + apiPrefix + path;
}

export function gatewayFetch(url: string, options?: RequestInit) {
  if (!url.startsWith(gateway(''))) {
    return Promise.reject(new Error('Địa chỉ API không hợp lệ.'));
  }
  return fetch(url, { ...options, redirect: 'error' });
}
