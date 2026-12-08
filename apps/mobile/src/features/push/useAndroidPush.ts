import Constants from 'expo-constants';
import { getRandomBytesAsync } from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { updatePushDevice, type PushGateway } from './push-api';

const installationKey = 'android-push-installation';
let installationPromise: Promise<string> | undefined;

function getInstallation() {
  installationPromise ??= (async () => {
    const stored = await SecureStore.getItemAsync(installationKey);
    if (stored) return stored;
    const bytes = await getRandomBytesAsync(32);
    const secret = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(installationKey, secret);
    return secret;
  })().catch(error => {
    installationPromise = undefined;
    throw error;
  });
  return installationPromise;
}

const foregroundTypes = new Set([
  'developmentTest', 'newClaim', 'claimApproved', 'claimDecision', 'finderResponseAccepted',
  'finderResponseDecision', 'newMessage', 'returnReminder', 'returnActivity',
]);

type ActivityTarget = { target: 'conversation' | 'claim' | 'finderResponse'; postId: string; resourceId: string };

export function useAndroidPush(
  pushGateway: PushGateway, accessToken: string | undefined, conversationOpen: { readonly current: boolean },
  openActivity: (target: ActivityTarget) => void,
) {
  const config = Constants.expoConfig?.extra;
  const projectId = config?.pushEnabled ? config.eas?.projectId as string | undefined : undefined;

  useEffect(() => {
    if (Platform.OS !== 'android' || !projectId) return;
    Notifications.setNotificationHandler({
      handleNotification: async notification => {
        const type = notification.request.content.data?.type;
        const show = Boolean(accessToken) && typeof type === 'string' && foregroundTypes.has(type)
          && !(type === 'newMessage' && conversationOpen.current);
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      },
    });
    return () => Notifications.setNotificationHandler(null);
  }, [accessToken, conversationOpen, projectId]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !projectId || !accessToken) return;
    let active = true;
    let last: string | undefined;
    function open(response: Notifications.NotificationResponse | null) {
      if (!active || !response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const { identifier, content } = response.notification.request;
      if (last === identifier) return;
      const { type, target, postId, resourceId } = content.data ?? {};
      if (type !== 'returnActivity' || (target !== 'conversation' && target !== 'claim' && target !== 'finderResponse')
          || typeof postId !== 'string' || !postId || typeof resourceId !== 'string' || !resourceId) return;
      last = identifier;
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      openActivity({ target, postId, resourceId });
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    return () => { active = false; subscription.remove(); };
  }, [accessToken, openActivity, projectId]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !projectId || !accessToken) return;
    const stop = new AbortController();
    let running = false;
    let pending = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let devicePushToken: Notifications.DevicePushToken | undefined;

    function scheduleSync() {
      if (stop.signal.aborted || AppState.currentState === 'background') return;
      clearTimeout(retry);
      pending = true;
      if (!running) void sync();
    }

    async function sync() {
      if (!projectId || !accessToken) return;
      pending = false;
      running = true;
      const nativeToken = devicePushToken;
      try {
        await Notifications.setNotificationChannelAsync('campus-updates', {
          name: 'Campus Lost & Found',
          importance: Notifications.AndroidImportance.DEFAULT,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        });
        const installation = await getInstallation();
        let permission = await Notifications.getPermissionsAsync();
        if (permission.status === 'undetermined' && permission.canAskAgain && !stop.signal.aborted) {
          permission = await Notifications.requestPermissionsAsync();
        }
        if (stop.signal.aborted) return;
        const token = permission.granted
          ? await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken: nativeToken })
          : undefined;
        if (stop.signal.aborted) return;
        const response = await updatePushDevice(pushGateway, accessToken, installation, stop.signal,
          token ? { expoPushToken: token.data } : undefined);
        if (response.status >= 500 || response.status === 429) throw new Error('Push registration unavailable');
        attempt = 0;
      } catch {
        if (!stop.signal.aborted) {
          retry = setTimeout(scheduleSync, Math.min(60_000, 1000 * 2 ** Math.min(attempt++, 6)));
        }
      } finally {
        running = false;
        if (pending) scheduleSync();
      }
    }

    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') scheduleSync();
    });
    const rotated = Notifications.addPushTokenListener(token => {
      devicePushToken = token;
      scheduleSync();
    });
    scheduleSync();
    return () => {
      stop.abort();
      clearTimeout(retry);
      appState.remove();
      rotated.remove();
    };
  }, [accessToken, projectId, pushGateway]);
}
