/** Картинка товару; без неї (або якщо не завантажилась) — перша літера назви. */
import { memo, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { styles } from './styles';

export const ItemThumb = memo(function ItemThumb({
  uri,
  name,
  size = 56,
}: {
  uri: string | null;
  name: string;
  size?: number;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: size, height: size, borderRadius: Math.max(6, Math.round(size / 6)) };
  if (uri && failed !== uri) {
    return (
      <Image
        source={{ uri }}
        style={[styles.thumb, box]}
        resizeMode="contain"
        onError={() => setFailed(uri)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={[styles.thumb, styles.thumbEmpty, box]}>
      <Text style={[styles.thumbLetter, { fontSize: Math.round(size * 0.4) }]}>
        {name.trim().charAt(0).toUpperCase() || '?'}
      </Text>
    </View>
  );
});
