import { Stack } from 'expo-router';
import { t } from '../../../i18n/uk';

export default function CardsLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: t.nav.home }} />
      <Stack.Screen name="silpo-setup" options={{ title: t.nav.silpoSetup }} />
      <Stack.Screen name="atb-setup" options={{ title: t.nav.atbSetup }} />
      <Stack.Screen name="status" options={{ title: t.nav.status }} />
    </Stack>
  );
}
