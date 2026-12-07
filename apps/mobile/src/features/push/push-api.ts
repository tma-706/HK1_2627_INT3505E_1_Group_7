import type { operations } from './push-api.generated';

export type PushGateway = {
  gateway: (path: string) => string;
  gatewayFetch: (url: string, options: RequestInit) => Promise<Response>;
};

type PushRegistration = operations['registerPushDevice']['requestBody']['content']['application/json'];

export async function updatePushDevice(
  { gateway, gatewayFetch }: PushGateway, accessToken: string, installation: string,
  signal: AbortSignal, body?: PushRegistration,
) {
  return gatewayFetch(gateway('me/push-devices/current'), {
    method: body ? 'PUT' : 'DELETE',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Push-Installation': installation,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
}
