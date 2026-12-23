// Side-effect module imported from index.ts before the router entry, so the headless widget
// handler exists on widget-only launches (same reason as notifications/backgroundTask).
import { Platform } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { onCardPayloadChange } from '../storage/secrets';
import { refreshCardsWidget, widgetTaskHandler } from './refresh';

if (Platform.OS === 'android') {
  registerWidgetTaskHandler(widgetTaskHandler);
  // Redraw whenever a Silpo/ATB code is saved or cleared.
  onCardPayloadChange(() => void refreshCardsWidget());
}
