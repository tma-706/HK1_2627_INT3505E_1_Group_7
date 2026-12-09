const apiPrefix = '/api/v1/';
export let gatewayOrigin = '';
export const gatewayReadTimeoutMs = 75_000;

export function configureGateway(origin?: string) {
  if (!origin || !/^https:\/\/[^/\\?#@\s]+\/?$/i.test(origin)) {
    throw new Error('Hãy cấu hình địa chỉ HTTPS của Core.');
  }
  gatewayOrigin = new URL(origin).origin;
}

export function gateway(path: string) {
  return gatewayOrigin + apiPrefix + path;
}

export function gatewayFetch(url: string, options?: RequestInit) {
  if (!gatewayOrigin || !url.startsWith(gatewayOrigin + apiPrefix)) {
    return Promise.reject(new Error('Địa chỉ API không hợp lệ.'));
  }
  return fetch(url, { ...options, redirect: 'error' });
}
