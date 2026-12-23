import { useEffect } from 'react';
import { DarkTheme, router, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { addSaleNotifyTapListener } from '../notifications/tapListener';
import { migrateKeychainAccessibility } from '../storage/secrets';
import { colors } from '../theme';

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    primary: colors.primary,
  },
};

export default function RootLayout() {
  useEffect(() => {
    // Raw keys written via secrets.setRaw (token expiry) are migrated too.
    migrateKeychainAccessibility(['silpo_token_expires_at', 'atb_token_expires_at']).catch(() => {});
  }, []);

  // The root layout mounts with the navigator, so routing from here is safe (incl. cold start).
  useEffect(
    () =>
      addSaleNotifyTapListener((data) => {
        router.navigate({ pathname: '/proposals', params: { tab: data.tab } });
      }),
    [],
  );

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        {/* Root level so the code covers the tab bar at the till. */}
        <Stack.Screen name="fullscreen" options={{ animation: 'fade', presentation: 'fullScreenModal' }} />
      </Stack>
    </ThemeProvider>
  );
}
