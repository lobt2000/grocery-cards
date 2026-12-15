import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { HomeScreen } from './src/screens/HomeScreen';
import { FullscreenCodeScreen } from './src/screens/FullscreenCodeScreen';
import { SilpoSetupScreen } from './src/screens/SilpoSetupScreen';
import { AtbSetupScreen } from './src/screens/AtbSetupScreen';
import { StatusScreen } from './src/screens/StatusScreen';
import { ReceiptsScreen } from './src/screens/ReceiptsScreen';
import { ProposalsScreen } from './src/screens/ProposalsScreen';
import type { CardsStackParamList, RootTabParamList } from './src/navigation';
import { t } from './src/i18n/uk';
import { colors } from './src/theme';

const Stack = createNativeStackNavigator<CardsStackParamList>();
const Tab = createBottomTabNavigator<RootTabParamList>();

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    primary: colors.ok,
  },
};

function CardsStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen name="Home" component={HomeScreen} options={{ title: t.nav.home }} />
      <Stack.Screen
        name="Fullscreen"
        component={FullscreenCodeScreen}
        options={{ headerShown: false, animation: 'fade' }}
      />
      <Stack.Screen name="SilpoSetup" component={SilpoSetupScreen} options={{ title: t.nav.silpoSetup }} />
      <Stack.Screen name="AtbSetup" component={AtbSetupScreen} options={{ title: t.nav.atbSetup }} />
      <Stack.Screen name="Status" component={StatusScreen} options={{ title: t.nav.status }} />
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <NavigationContainer theme={theme}>
      <StatusBar style="light" />
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
          tabBarActiveTintColor: colors.ok,
          tabBarInactiveTintColor: colors.muted,
          tabBarIcon: ({ color, size, focused }) => {
            const name =
              route.name === 'CardsTab'
                ? focused
                  ? 'card'
                  : 'card-outline'
                : route.name === 'Receipts'
                  ? focused
                    ? 'receipt'
                    : 'receipt-outline'
                  : focused
                    ? 'pricetag'
                    : 'pricetag-outline';
            return <Ionicons name={name} size={size} color={color} />;
          },
        })}
      >
        <Tab.Screen
          name="CardsTab"
          component={CardsStack}
          options={{ title: t.tabs.cards, tabBarLabel: t.tabs.cards }}
        />
        <Tab.Screen
          name="Receipts"
          component={ReceiptsScreen}
          options={{
            headerShown: true,
            title: t.nav.receipts,
            tabBarLabel: t.tabs.receipts,
          }}
        />
        <Tab.Screen
          name="Proposals"
          component={ProposalsScreen}
          options={{
            headerShown: true,
            title: t.nav.proposals,
            tabBarLabel: t.tabs.proposals,
          }}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
