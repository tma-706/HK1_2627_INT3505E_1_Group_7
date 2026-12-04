import * as Location from 'expo-location';
import { GPS_WAIT_MS, type GpsSource } from './location-effects';

export const androidGps: GpsSource = {
  requestPermission: async () => (await Location.requestForegroundPermissionsAsync()).granted,
  locate: signal => new Promise((resolve, reject) => {
    const oldestFix = Date.now() - GPS_WAIT_MS;
    let subscription: Location.LocationSubscription | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      subscription?.remove();
      signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      stop();
      reject(new Error('GPS cancelled'));
    };
    const fail = () => {
      stop();
      reject(new Error('GPS unavailable'));
    };
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    void Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false },
      ({ coords: { latitude, longitude }, timestamp }) => {
        if (stopped || timestamp < oldestFix) return;
        stop();
        resolve({ latitude, longitude });
      },
      fail,
    ).then(watch => {
      if (stopped) watch.remove();
      else subscription = watch;
    }, fail);
  }),
};
