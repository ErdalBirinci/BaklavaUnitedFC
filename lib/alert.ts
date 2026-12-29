import { Alert as NativeAlert, Platform, type AlertButton, type AlertOptions } from 'react-native';

/**
 * Cross-platform Alert wrapper.
 * React Native Web implements Alert.alert as an empty function, so confirmation
 * buttons never ran on the PWA/web build. This wrapper delegates to the native
 * Alert on iOS/Android and to browser alert/confirm dialogs on web.
 */
function showAlert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  if (Platform.OS !== 'web') {
    NativeAlert.alert(title, message, buttons, options);
    return;
  }
  if (typeof window === 'undefined') return;

  const text = message ? `${title}\n\n${message}` : title;
  if (!buttons || buttons.length === 0) {
    window.alert(text);
    return;
  }
  if (buttons.length === 1) {
    window.alert(text);
    buttons[0].onPress?.();
    return;
  }

  const cancelButton = buttons.find((button) => button.style === 'cancel');
  const actionButtons = buttons.filter((button) => button.style !== 'cancel');
  const confirmButton = actionButtons[actionButtons.length - 1];

  if (window.confirm(text)) {
    confirmButton?.onPress?.();
  } else {
    cancelButton?.onPress?.();
  }
}

export const Alert = {
  alert: showAlert,
};
