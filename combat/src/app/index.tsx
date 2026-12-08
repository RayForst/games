import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { Portrait } from '@/components/Portrait';
import { SideBadge } from '@/components/SideBadge';
import { Txt } from '@/components/Txt';
import { rankFor } from '@/game';
import { CLOUD_ENABLED, checkCredentials, clearNotice, login, logout, refreshFromServer, register, useCloud } from '@/net/cloud';
import { useGame } from '@/store/useGame';
import { UI_ICONS } from '@/ui/icons.generated';
import { colors, fonts, radius, spacing } from '@/ui/theme';

const HERO_IMAGE = require('../../assets/map/city.webp');
/** С этой ширины страница раскладывается по-десктопному: высокая шапка и три колонки под ней. */
const WIDE = 900;

const LINKS: { title: string; href: Href }[] = [
  { title: 'Об игре', href: '/about' },
  { title: 'Мир', href: '/lore' },
  { title: 'Рейтинг', href: '/rating' },
];

type Mode = 'login' | 'register';

/**
 * Стартовая страница: вывеска, вход, ссылки на открытые страницы. Игра начинается отсюда всегда —
 * и у новичка (регистрация → создание бойца), и у того, чей боец уже есть (вход или «Войти в игру»).
 */
export default function Landing() {
  const character = useGame((s) => s.character);
  const fightActive = useGame((s) => s.fight?.status === 'active');
  const session = useCloud((s) => s.session);
  const notice = useCloud((s) => s.notice);
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  // Есть учётка — проверяем, не наиграли ли с другого устройства новее.
  useEffect(() => {
    void refreshFromServer();
  }, []);

  const enter = () => router.replace(fightActive ? '/fight' : '/(tabs)/city');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { height: wide ? 360 : 230 }]}>
          <Image source={HERO_IMAGE} style={styles.heroImage} resizeMode="cover" accessibilityIgnoresInvertColors />
          <LinearGradient colors={['rgba(20,16,12,0.88)', 'rgba(20,16,12,0.3)', 'rgba(20,16,12,0.94)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
          <View style={styles.rule} />
          <View style={styles.heroCenter}>
            <View style={[styles.emblem, wide && styles.emblemWide]}>
              <Image source={UI_ICONS.fists} style={wide ? styles.fistsWide : styles.fists} resizeMode="contain" />
            </View>
            <Txt accessibilityRole="header" style={[styles.title, wide && styles.titleWide]}>
              Бойцовский клуб
            </Txt>
            <Txt center color={colors.text} style={styles.tagline}>
              Первое правило: бей первым.
            </Txt>
          </View>
          <View style={styles.rule} />
        </View>

        <View style={[styles.body, wide && styles.bodyWide]}>
          {wide ? <Aside icon="hand-left" title="Пошаговый бой" text="Пять зон удара, четыре блока. Думай, куда бьёшь и что закрываешь." /> : null}

          <View style={styles.gate}>
            {notice ? (
              <Pressable onPress={clearNotice} accessibilityRole="button" accessibilityLabel="Скрыть сообщение" style={styles.notice}>
                <Txt variant="small" color={colors.text}>
                  {notice}
                </Txt>
              </Pressable>
            ) : null}
            {character ? (
              <>
                <View style={styles.fighter}>
                  <Portrait seed={character.name} race={character.race} size={60} tight />
                  <View style={styles.flex}>
                    <View style={styles.fighterName}>
                      <Txt variant="heading" numberOfLines={1} style={styles.shrink}>
                        {character.name}
                      </Txt>
                      <SideBadge side={character.side} />
                    </View>
                    <Txt variant="small">
                      {character.level} ур. · {rankFor(character.rating)}
                    </Txt>
                  </View>
                </View>
                <Button title="Войти в игру" onPress={enter} />
                {session ? <Account login={session.login} /> : CLOUD_ENABLED ? <Attach /> : null}
              </>
            ) : CLOUD_ENABLED && !session ? (
              <Credentials mode="login" />
            ) : (
              <>
                {session ? <Account login={session.login} /> : null}
                <Button title="Создать бойца" onPress={() => router.push('/create')} />
              </>
            )}
          </View>

          {wide ? <Aside icon="construct" title="Мир в работе" text="Игра развивается: правила, цены и цифры могут меняться." right /> : null}
        </View>

        <View style={styles.links} accessibilityRole="menu">
          {LINKS.map((l) => (
            <Pressable key={l.title} onPress={() => router.push(l.href)} accessibilityRole="link" style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
              <Txt color={colors.text}>{l.title}</Txt>
            </Pressable>
          ))}
        </View>

        {!wide ? (
          <View style={styles.asidesNarrow}>
            <Aside icon="hand-left" title="Пошаговый бой" text="Пять зон удара, четыре блока. Думай, куда бьёшь и что закрываешь." />
            <Aside icon="construct" title="Мир в работе" text="Игра развивается: правила, цены и цифры могут меняться." />
          </View>
        ) : null}

        <Txt variant="small" center color={colors.textDim} style={styles.footer}>
          {CLOUD_ENABLED ? 'С учёткой боец хранится на сервере — заходи с любого устройства.' : 'Офлайн-версия: боец хранится на этом устройстве.'}
        </Txt>
      </ScrollView>
    </SafeAreaView>
  );
}

function Aside({ icon, title, text, right }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; text: string; right?: boolean }) {
  return (
    <View style={[styles.aside, right && styles.asideRight]}>
      <View style={styles.asideIcon}>
        <Ionicons name={icon} size={20} color={colors.gold} />
      </View>
      <View style={styles.flex}>
        <Txt variant="small" bold color={colors.text} style={right ? styles.textRight : undefined}>
          {title}
        </Txt>
        <Txt variant="small" style={right ? styles.textRight : undefined}>
          {text}
        </Txt>
      </View>
    </View>
  );
}

/** Строка «ты вошёл как …» с выходом. Выход сначала отправляет бойца на сервер. */
function Account({ login: name }: { login: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = async () => {
    setBusy(true);
    setError(null);
    const r = await logout();
    setBusy(false);
    if (!r.ok) setError(r.reason);
  };
  return (
    <>
      <View style={styles.account}>
        <Txt variant="small" style={styles.flex} numberOfLines={1}>
          Учётка: <Txt variant="small" color={colors.text}>{name}</Txt>
        </Txt>
        <Button title={busy ? 'Выхожу…' : 'Выйти'} variant="ghost" small disabled={busy} onPress={leave} />
      </View>
      {error ? (
        <Txt variant="small" color={colors.red}>
          {error}
        </Txt>
      ) : null}
    </>
  );
}

/** Боец есть, учётки нет: предложить завести её (боец уедет на сервер) или войти в существующую. */
function Attach() {
  const [mode, setMode] = useState<Mode | null>(null);
  if (!mode) {
    return (
      <>
        <Txt variant="small" center>
          Боец живёт только на этом устройстве.
        </Txt>
        <View style={styles.row}>
          <Button title="Завести учётку" variant="secondary" small onPress={() => setMode('register')} style={styles.flex} />
          <Button title="Другая учётка" variant="ghost" small onPress={() => setMode('login')} style={styles.flex} />
        </View>
      </>
    );
  }
  return <Credentials mode={mode} replaces onCancel={() => setMode(null)} />;
}

/**
 * Логин и пароль. `login` — вход (боец приезжает с сервера), `register` — учётка для бойца, который уже есть.
 * `replaces` — на устройстве есть боец без учётки: вход его заменит, об этом предупреждаем.
 */
function Credentials({ mode, replaces, onCancel }: { mode: Mode; replaces?: boolean; onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  const submit = async () => {
    if (busy) return;
    const bad = mode === 'register' ? checkCredentials(name, password) : !name.trim() || !password ? 'Нужны логин и пароль' : null;
    if (bad) {
      setError(bad);
      return;
    }
    setBusy(true);
    setError(null);
    const r = mode === 'register' ? await register(name, password) : await login(name, password);
    setBusy(false);
    if (!r.ok) {
      setError(r.reason);
      return;
    }
    if (mode === 'login') {
      const s = useGame.getState();
      // Учётка без бойца (зарегистрировался и не создал) — на создание.
      router.replace(!s.character ? '/create' : s.fight?.status === 'active' ? '/fight' : '/(tabs)/city');
    }
  };

  return (
    <>
      {mode === 'register' ? (
        <Txt variant="small">Боец уедет на сервер — сможешь зайти с другого устройства. Почты нет: пароль не восстановить, запиши его.</Txt>
      ) : replaces ? (
        <Txt variant="small" color={colors.gold}>
          Боец с этого устройства будет заменён тем, что на сервере.
        </Txt>
      ) : null}
      <Input
        value={name}
        onChangeText={setName}
        placeholder="Логин"
        accessibilityLabel="Логин"
        autoCapitalize="none"
        autoComplete="username"
        maxLength={20}
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        style={styles.field}
      />
      <Input
        ref={passwordRef}
        value={password}
        onChangeText={setPassword}
        placeholder="Пароль"
        accessibilityLabel="Пароль"
        secureTextEntry
        autoCapitalize="none"
        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
        maxLength={72}
        returnKeyType="done"
        onSubmitEditing={submit}
        style={styles.field}
      />
      {error ? (
        <Txt variant="small" color={colors.red} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
      <View style={styles.row}>
        <Button title={busy ? 'Минуту…' : mode === 'register' ? 'Завести учётку' : replaces ? 'Войти и заменить' : 'Войти'} small disabled={busy} onPress={submit} style={styles.flex} />
        {onCancel ? (
          <Button title="Отмена" variant="ghost" small disabled={busy} onPress={onCancel} style={styles.flex} />
        ) : (
          <Button title="Регистрация" variant="secondary" small disabled={busy} onPress={() => router.push('/create')} style={styles.flex} />
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.black },
  scroll: { flexGrow: 1, paddingBottom: spacing.xxl },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', gap: spacing.sm },

  hero: { width: '100%', overflow: 'hidden', justifyContent: 'space-between', backgroundColor: colors.bg },
  heroImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  /** Латунная кайма сверху и снизу вывески. */
  rule: { height: 3, backgroundColor: colors.goldDim, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.black },
  heroCenter: { alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg },
  emblem: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2,
    borderColor: colors.gold,
    backgroundColor: 'rgba(20,16,12,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emblemWide: { width: 112, height: 112, borderRadius: 56, borderWidth: 3 },
  fists: { width: 48, height: 48 },
  fistsWide: { width: 72, height: 72 },
  title: {
    fontFamily: fonts.title,
    fontWeight: '700',
    fontSize: 32,
    lineHeight: 38,
    color: colors.gold,
    textAlign: 'center',
    letterSpacing: 1,
    textShadowColor: colors.black,
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  titleWide: { fontSize: 52, lineHeight: 60, letterSpacing: 2 },
  tagline: { textShadowColor: colors.black, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },

  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, alignItems: 'center' },
  bodyWide: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.xl, width: '100%', maxWidth: 1200, alignSelf: 'center' },
  gate: { width: '100%', maxWidth: 320, gap: spacing.sm },
  field: { paddingVertical: 8, fontSize: 15, borderRadius: radius.sm },
  notice: { padding: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.goldDim, backgroundColor: colors.bgElevated },
  fighter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  fighterName: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  account: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },

  aside: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1, maxWidth: 260 },
  asideRight: { flexDirection: 'row-reverse' },
  asideIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.goldDim,
    backgroundColor: colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textRight: { textAlign: 'right' },
  asidesNarrow: { gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, alignItems: 'center' },

  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.xs, paddingTop: spacing.xl, paddingHorizontal: spacing.lg },
  link: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  footer: { paddingTop: spacing.lg, paddingHorizontal: spacing.lg },
});
