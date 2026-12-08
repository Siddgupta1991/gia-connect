import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { repo } from '../data';

const TOKEN_KEY = 'gia.pushToken.v1';

// Show alerts as a banner even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Asks for permission, gets this phone's Expo push token and saves it for the signed in person.
 * Quietly does nothing on simulators, on the offline build, or when Firebase is not set up yet.
 */
export async function registerPush(userId: string): Promise<void> {
  if (repo.mode !== 'online' || !Device.isDevice) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Complaint updates',
      // Re-exported through a nested export *, which the lint rule cannot follow. TypeScript checks it.
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  await repo.savePushToken(userId, token, Platform.OS);
  await AsyncStorage.setItem(TOKEN_KEY, token);
}

/** Stops pushes to this phone for the person who is signing out. */
export async function unregisterPush(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      await AsyncStorage.removeItem(TOKEN_KEY);
      await repo.removePushToken(token);
    }
  } catch {
    // Signing out must never fail because of push.
  }
}

/** Calls back with the complaint id when someone taps a push. */
export function onPushOpened(open: (complaintId: string) => void): () => void {
  const handle = (r: Notifications.NotificationResponse | null) => {
    const id = r?.notification.request.content.data?.complaintId;
    if (typeof id === 'string' && id) open(id);
  };
  Notifications.getLastNotificationResponseAsync().then(handle).catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  return () => sub.remove();
}
