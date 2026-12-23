import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable } from 'react-native';
import { styles } from './styles';

export function IconButton({
  name,
  color,
  label,
  selected,
  onPress,
}: {
  name: ComponentProps<typeof Ionicons>['name'];
  color: string;
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.iconBtn, selected && { borderColor: color, backgroundColor: color + '22' }]}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
    >
      <Ionicons name={name} size={20} color={color} />
    </Pressable>
  );
}
