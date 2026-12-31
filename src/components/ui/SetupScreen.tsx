import { useHeaderHeight } from 'expo-router/react-navigation';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text } from 'react-native';
import { colors, spacing } from '../../theme';

/**
 * Store settings: a form that stays above the keyboard, with the result of the last action pinned
 * under it. Inside the scrolling form the result was usually out of sight.
 */
export function SetupScreen({ msg, children }: { msg: string | null; children: ReactNode }) {
  const headerHeight = useHeaderHeight();
  return (
    // Android too: edge-to-edge windows don't resize for the keyboard.
    <KeyboardAvoidingView style={styles.root} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView style={styles.form} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {msg ? (
        <Text style={styles.msg} accessibilityLiveRegion="polite">
          {msg}
        </Text>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  form: { flex: 1 },
  content: { padding: spacing.xl, paddingBottom: 40 },
  msg: {
    color: colors.info,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    lineHeight: 20,
  },
});
