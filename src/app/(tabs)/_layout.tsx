import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { ti } from '../../i18n/insights';
import { ts } from '../../i18n/shopping';
import { t } from '../../i18n/uk';
import { colors } from '../../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function icon(active: IconName, inactive: IconName) {
  return function TabIcon({ color, size, focused }: { color: ColorValue; size: number; focused: boolean }) {
    return <Ionicons name={focused ? active : inactive} size={size} color={color as string} />;
  };
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
      }}
    >
      <Tabs.Screen
        name="(cards)"
        options={{ headerShown: false, title: t.tabs.cards, tabBarIcon: icon('card', 'card-outline') }}
      />
      <Tabs.Screen
        name="receipts"
        options={{
          title: t.nav.receipts,
          tabBarLabel: t.tabs.receipts,
          tabBarIcon: icon('receipt', 'receipt-outline'),
        }}
      />
      <Tabs.Screen
        name="insights"
        options={{ title: ti.title, tabBarIcon: icon('stats-chart', 'stats-chart-outline') }}
      />
      <Tabs.Screen
        name="list"
        options={{ title: ts.title, tabBarIcon: icon('basket', 'basket-outline') }}
      />
      <Tabs.Screen
        name="proposals"
        options={{
          title: t.nav.proposals,
          tabBarLabel: t.tabs.proposals,
          tabBarIcon: icon('pricetag', 'pricetag-outline'),
        }}
      />
    </Tabs>
  );
}
