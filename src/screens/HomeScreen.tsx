import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BackupSection } from '../components/BackupSection';
import { LoyaltyCode } from '../components/LoyaltyCode';
import { useHomeCards } from '../hooks/useHomeCards';
import { t } from '../i18n/uk';
import { colors, spacing, textStyles } from '../theme';

function openFullscreen(store: 'silpo' | 'atb', payload: string) {
  router.push({ pathname: '/fullscreen', params: { store, payload } });
}

export function HomeScreen() {
  const {
    silpo,
    atb,
    silpoLoggedIn,
    atbLoggedIn,
    syncMsg,
    busy,
    codeBusy,
    onRefresh,
    refreshCode,
    silpoStatus,
    atbStatus,
    atbEmpty,
    silpoEmpty,
    staleLine,
    firstStore,
  } = useHomeCards();

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={onRefresh} tintColor={colors.text} />}
    >
      <Text style={styles.title}>{t.brand}</Text>
      <Text style={styles.sub}>{t.home.subtitle}</Text>

      {/* The card you're more likely to need right now goes on top. */}
      {(firstStore === 'atb' ? (['atb', 'silpo'] as const) : (['silpo', 'atb'] as const)).map((store) =>
        store === 'silpo' ? (
          <LoyaltyCode
            key="silpo"
            storeLabel={t.stores.silpo}
            accent={colors.silpo}
            store="silpo"
            payload={silpo}
            canRefresh={silpoLoggedIn}
            refreshing={codeBusy.silpo}
            onRefresh={() => void refreshCode('silpo')}
            statusLine={silpoStatus}
            warnLine={staleLine('silpo')}
            emptyHint={silpoEmpty}
            onPress={() => silpo && openFullscreen('silpo', silpo)}
            onSetupPress={() => router.push('/silpo-setup')}
          />
        ) : (
          <LoyaltyCode
            key="atb"
            storeLabel={t.stores.atb}
            accent={colors.atb}
            store="atb"
            payload={atb}
            canRefresh={atbLoggedIn}
            refreshing={codeBusy.atb}
            onRefresh={() => void refreshCode('atb')}
            statusLine={atbStatus}
            warnLine={staleLine('atb')}
            emptyHint={atbEmpty}
            onPress={() => atb && openFullscreen('atb', atb)}
            onSetupPress={() => router.push('/atb-setup')}
          />
        ),
      )}

      <View style={styles.row}>
        <Text style={styles.link} onPress={() => router.push('/silpo-setup')}>
          {t.home.silpoSetup}
        </Text>
        <Text style={styles.link} onPress={() => router.push('/atb-setup')}>
          {t.home.atbSetup}
        </Text>
        <Text style={styles.link} onPress={() => router.push('/status')}>
          {t.home.status}
        </Text>
      </View>

      {busy ? <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.md }} /> : null}
      {syncMsg ? <Text style={styles.sync}>{syncMsg}</Text> : null}

      <BackupSection />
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
