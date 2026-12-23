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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: blocked }}
      onPress={onPress}
      disabled={blocked}
      style={[
        styles[variant],
        variant === 'primary' && { backgroundColor: color ?? colors.ok },
        blocked && styles.blocked,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'primary' ? '#111' : colors.text} />
      ) : (
        <Text
          style={[
            variant === 'primary' && styles.primaryText,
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
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  secondary: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  link: { alignItems: 'center', marginBottom: 10 },
  blocked: { opacity: 0.7 },
  primaryText: { color: '#111', fontWeight: '800' },
  secondaryText: { color: colors.text, fontWeight: '600' },
  linkText: { ...textStyles.link, textAlign: 'center' },
});
