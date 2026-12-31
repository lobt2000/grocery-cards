import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BackupSection } from '../components/BackupSection';
import { LoyaltyCode } from '../components/LoyaltyCode';
import { useHomeCards } from '../hooks/useHomeCards';
import { t } from '../i18n/uk';
import { openSilpoQr } from '../till/officialApps';
import { colors, spacing, textStyles } from '../theme';

function openFullscreen(store: 'silpo' | 'atb') {
  // navigate, not push: a fast second tap must not open the code twice.
  router.navigate({ pathname: '/fullscreen', params: { store } });
}

function HomeLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [styles.linkBox, pressed && styles.pressed]}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

export function HomeScreen() {
  const {
    silpo,
    atb,
    silpoLoggedIn,
    syncMsg,
    busy,
    codeBusy,
    onRefresh,
    refreshCode,
    silpoStatus,
    atbStatus,
    atbEmpty,
    silpoEmpty,
    silpoWarn,
    atbWarn,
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
      {syncMsg ? (
        <Text style={styles.sync} accessibilityLiveRegion="polite">
          {syncMsg}
        </Text>
      ) : null}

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
            refreshing={codeBusy}
            onRefresh={() => void refreshCode()}
            statusLine={silpoStatus}
            warnLine={silpoWarn}
            emptyHint={silpoEmpty}
            onPress={() => silpo && openFullscreen('silpo')}
            action={{ label: t.loyalty.openSilpoQr, onPress: () => void openSilpoQr() }}
            onSetupPress={() => router.push('/silpo-setup')}
          />
        ) : (
          <LoyaltyCode
            key="atb"
            storeLabel={t.stores.atb}
            accent={colors.atb}
            store="atb"
            payload={atb}
            statusLine={atbStatus}
            warnLine={atbWarn}
            emptyHint={atbEmpty}
            onPress={() => atb && openFullscreen('atb')}
            onSetupPress={() => router.push('/atb-setup')}
          />
        ),
      )}

      <View style={styles.row}>
        <HomeLink label={t.home.silpoSetup} onPress={() => router.push('/silpo-setup')} />
        <HomeLink label={t.home.atbSetup} onPress={() => router.push('/atb-setup')} />
        <HomeLink label={t.home.status} onPress={() => router.push('/status')} />
      </View>

      <BackupSection />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 40 },
  title: { ...textStyles.title, marginBottom: 6 },
  sub: { color: colors.muted, marginBottom: 18, lineHeight: 20 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.lg },
  linkBox: { minHeight: 44, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  link: textStyles.link,
  sync: { color: colors.info, fontSize: 13, lineHeight: 18, marginBottom: 14 },
});
