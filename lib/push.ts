import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { supabase } from '@/lib/supabase';

const PUSH_TOKEN_KEY = 'baklava:push-token';
let configured = false;

export type PushPermissionStatus = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export function configureNotifications(): void {
  if (configured || Platform.OS === 'web') return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'Baklava United FC Bildirimleri',
      description: 'Kadro kilidi, maç sonuçları ve haftalık puan bildirimleri',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#D8B45A',
      sound: 'default',
    }).catch(() => undefined);
  }
}

function getProjectId(): string | undefined {
  const easConfig = Constants.easConfig as { projectId?: string } | null | undefined;
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return easConfig?.projectId ?? extra?.eas?.projectId;
}

export async function getNotificationPermissionStatus(): Promise<PushPermissionStatus> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    configureNotifications();
    const permission = await Notifications.getPermissionsAsync();
    if (permission.granted) return 'granted';
    return permission.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/**
 * Requests notification permission ONLY when the user explicitly asks for it
 * (profile screen button). Registers the Expo push token with Supabase.
 */
export async function enablePushNotifications(): Promise<{ ok: boolean; token?: string; message: string }> {
  if (Platform.OS === 'web') {
    return { ok: false, message: 'Push bildirimleri yalnızca Android ve iOS uygulamalarında kullanılabilir.' };
  }
  configureNotifications();
  if (!Device.isDevice) {
    return { ok: false, message: 'Push bildirimleri yalnızca fiziksel cihazlarda kullanılabilir.' };
  }
  try {
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) {
      return { ok: false, message: 'Bildirim izni verilmedi. İstediğiniz zaman profil ekranından açabilirsiniz.' };
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Baklava United FC Bildirimleri',
        description: 'Kadro kilidi, maç sonuçları ve haftalık puan bildirimleri',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#D8B45A',
        sound: 'default',
      });
    }

    const projectId = getProjectId();
    if (!projectId) {
      return {
        ok: false,
        message: 'Push bildirimleri için EAS proje kimliği tanımlı değil. Kurulum adımlarını README dosyasından izleyin.',
      };
    }

    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { error } = await supabase.rpc('register_push_token', {
      p_expo_push_token: token,
      p_platform: Platform.OS,
      p_device_name: `${Device.manufacturer ?? ''} ${Device.modelName ?? ''}`.trim(),
    });
    if (error) throw error;
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
    return { ok: true, token, message: 'Push bildirimleri açıldı.' };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && /proje|EAS/i.test(error.message)
        ? error.message
        : 'Push bildirimleri kaydedilemedi. Lütfen daha sonra tekrar deneyin.',
    };
  }
}

/** Silent re-registration on login only if permission was already granted. Never prompts. */
export async function registerPushIfPermitted(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    configureNotifications();
    const permission = await Notifications.getPermissionsAsync();
    if (permission.granted) {
      await enablePushNotifications();
    }
  } catch {
    // Push registration is best-effort and must never block login.
  }
}

export async function deactivateCurrentPushToken(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
    if (token) {
      await supabase.rpc('deactivate_push_token', { p_expo_push_token: token });
      await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
}
