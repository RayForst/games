import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { initCloud, refreshFromServer, syncNow, useCloud } from '@/net/cloud';
import { useGame } from '@/store/useGame';
import { colors } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const hydrated = useGame((s) => s.hydrated);
  const setHydrated = useGame((s) => s.setHydrated);
  const tick = useGame((s) => s.tick);
  const cloudReady = useCloud((s) => s.ready);
  const kicks = useCloud((s) => s.kicks);

  useEffect(() => {
    void initCloud();
  }, []);

  // Сейв подменили с сервера посреди игры (играли с другого устройства) — назад на стартовую.
  useEffect(() => {
    if (kicks > 0) router.replace('/');
  }, [kicks]);

  // Страховка: если хранилище не ответило, всё равно показываем приложение.
  useEffect(() => {
    const t = setTimeout(setHydrated, 3000);
    return () => clearTimeout(t);
  }, [setHydrated]);

  useEffect(() => {
    if (!hydrated) return;
    tick();
    SplashScreen.hideAsync().catch(() => {});
  }, [hydrated, tick]);

  // Регенерация hp идёт по часам: пересчитываем при возврате в приложение и раз в 5 секунд.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        tick();
        void refreshFromServer(true);
      } else {
        // Уходим в фон — боец уезжает на сервер, если есть учётка.
        void syncNow();
      }
    });
    const interval = setInterval(tick, 5000);
    return () => {
      sub.remove();
      clearInterval(interval);
    };
  }, [tick]);

  if (!hydrated || !cloudReady) return <View style={styles.splash} />;

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: styles.content }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="create" />
        <Stack.Screen name="about" />
        <Stack.Screen name="lore" />
        <Stack.Screen name="rating" />
        <Stack.Screen name="(tabs)" />
        {/* Заведения города — обычные экраны стека поверх табов, назад ведёт в город. */}
        <Stack.Screen name="arena" />
        <Stack.Screen name="shop" />
        <Stack.Screen name="healer" />
        <Stack.Screen name="mine" />
        <Stack.Screen name="smithy" />
        <Stack.Screen name="tavern" />
        <Stack.Screen name="story" />
        <Stack.Screen name="castle" />
        <Stack.Screen name="world" />
        <Stack.Screen name="caravan" />
        <Stack.Screen name="chat" />
        <Stack.Screen name="guild" />
        <Stack.Screen name="admin" />
        <Stack.Screen name="daily" />
        <Stack.Screen name="boutique" />
        <Stack.Screen
          name="fight"
          options={{ presentation: 'fullScreenModal', gestureEnabled: false, animation: 'slide_from_bottom' }}
        />
        <Stack.Screen name="stats" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: colors.bg },
  content: { backgroundColor: colors.bg },
});
