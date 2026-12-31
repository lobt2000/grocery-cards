import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { colors, radius, spacing, textStyles } from '../../theme';

type Props = {
  label: string;
  onPress: () => void;
  /** Default 'primary'. */
  variant?: 'primary' | 'secondary' | 'link';
  /** Fill color of a primary button, text color of a link. */
  color?: string;
  /** Shows a spinner instead of the label and blocks presses. */
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  color,
  busy = false,
  disabled = false,
  style,
  textStyle,
}: Props) {
  const blocked = busy || disabled;
  const onFill = color ? colors.onAccent : colors.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: blocked }}
      onPress={onPress}
      disabled={blocked}
      style={({ pressed }) => [
        styles[variant],
        variant === 'primary' && { backgroundColor: color ?? colors.primary },
        pressed && styles.pressed,
        blocked && styles.blocked,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'primary' ? onFill : colors.text} />
      ) : (
        <Text
          style={[
            variant === 'primary' && [styles.primaryText, { color: onFill }],
            variant === 'secondary' && styles.secondaryText,
            variant === 'link' && styles.linkText,
            variant === 'link' && color ? { color } : null,
            textStyle,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  primary: {
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  secondary: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  link: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  pressed: { opacity: 0.75 },
  blocked: { opacity: 0.5 },
  primaryText: { color: colors.onPrimary, fontWeight: '800' },
  secondaryText: { color: colors.text, fontWeight: '600' },
  linkText: { ...textStyles.link, textAlign: 'center' },
});
