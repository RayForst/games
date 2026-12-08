import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Screen } from './Screen';
import { Txt } from './Txt';
import { colors, spacing } from '@/ui/theme';

interface Props {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

/** Страница со стартовой («Об игре», «Мир», «Рейтинг»): открыта без входа, колонка по центру, назад — на главную. */
export function PublicPage({ title, subtitle, children }: Props) {
  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  return (
    <Screen maxWidth={760} edges={['top', 'left', 'right', 'bottom']}>
      <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Назад: на главную" style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
        <Ionicons name="chevron-back" size={20} color={colors.gold} />
        <Txt variant="gold">На главную</Txt>
      </Pressable>
      <View style={styles.head}>
        <Txt variant="title">{title}</Txt>
        {subtitle ? <Txt variant="muted">{subtitle}</Txt> : null}
      </View>
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4, alignSelf: 'flex-start' },
  pressed: { opacity: 0.7 },
  head: { gap: spacing.xs, paddingVertical: spacing.sm },
});
