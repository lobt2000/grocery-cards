import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LoyaltyCode } from '../components/LoyaltyCode';
import { useHomeCards } from '../hooks/useHomeCards';
import { t } from '../i18n/uk';
import type { RootStackParamList } from '../navigation';
import { colors, spacing, textStyles } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

export function HomeScreen({ navigation }: Props) {
  const {
    silpo,
    atb,
    silpoLoggedIn,
    atbLoggedIn,
    syncMsg,
    busy,
    qrBusy,
    onRefresh,
    refreshStoreQr,
    silpoStatus,
    atbStatus,
    atbEmpty,
    silpoEmpty,
  } = useHomeCards();

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={onRefresh} tintColor={colors.text} />}
    >
      <Text style={styles.title}>{t.brand}</Text>
      <Text style={styles.sub}>{t.home.subtitle}</Text>

      <LoyaltyCode
        store="silpo"
        storeLabel={t.stores.silpo}
        accent={colors.silpo}
        payload={silpo}
        statusLine={silpoStatus}
        emptyHint={silpoEmpty}
        canRefresh={silpoLoggedIn}
        refreshing={qrBusy.silpo}
        onRefresh={() => void refreshStoreQr('silpo')}
        onPress={() => silpo && navigation.navigate('Fullscreen', { store: 'silpo', payload: silpo })}
        onSetupPress={() => navigation.navigate('SilpoSetup')}
      />

      <LoyaltyCode
        store="atb"
        storeLabel={t.stores.atb}
        accent={colors.atb}
        payload={atb}
        statusLine={atbStatus}
        emptyHint={atbEmpty}
        canRefresh={atbLoggedIn}
        refreshing={qrBusy.atb}
        onRefresh={() => void refreshStoreQr('atb')}
        onPress={() => atb && navigation.navigate('Fullscreen', { store: 'atb', payload: atb })}
        onSetupPress={() => navigation.navigate('AtbSetup')}
      />

      <View style={styles.row}>
        <Text style={styles.link} onPress={() => navigation.navigate('SilpoSetup')}>
          {t.home.silpoSetup}
        </Text>
        <Text style={styles.link} onPress={() => navigation.navigate('AtbSetup')}>
          {t.home.atbSetup}
        </Text>
        <Text style={styles.link} onPress={() => navigation.navigate('Status')}>
          {t.home.status}
        </Text>
      </View>

      {busy ? <ActivityIndicator color={colors.ok} style={{ marginTop: spacing.md }} /> : null}
      {syncMsg ? <Text style={styles.sync}>{syncMsg}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 40 },
  title: { ...textStyles.title, marginBottom: 6 },
  sub: { color: colors.muted, marginBottom: 18, lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  link: textStyles.link,
  sync: { ...textStyles.caption, marginTop: 14 },
});
