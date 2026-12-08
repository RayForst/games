import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Portrait } from '@/components/Portrait';
import { PublicPage } from '@/components/PublicPage';
import { SideBadge } from '@/components/SideBadge';
import { Txt } from '@/components/Txt';
import { RACES_BY_ID, SIDES_BY_ID, rankFor, type RaceId, type SideId } from '@/game';
import { CLOUD_ENABLED, fetchTop } from '@/net/cloud';
import type { FighterSummary } from '@/net/protocol';
import { useGame } from '@/store/useGame';
import { colors, radius, spacing } from '@/ui/theme';

const sideOf = (s?: string): SideId | null => (s && s in SIDES_BY_ID ? (s as SideId) : null);
const raceOf = (r?: string): RaceId | undefined => (r && r in RACES_BY_ID ? (r as RaceId) : undefined);

/** «Рейтинг»: бойцы с учётками, по рейтингу. Карточку бойца телефон шлёт серверу вместе с сейвом. */
export default function RatingScreen() {
  const me = useGame((s) => s.character?.name);
  const [list, setList] = useState<FighterSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!CLOUD_ENABLED) return;
    let alive = true;
    fetchTop(50).then(
      (top) => alive && setList(top),
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const retry = () => {
    setError(null);
    setList(null);
    setAttempt((n) => n + 1);
  };

  return (
    <PublicPage title="Рейтинг" subtitle="Бойцы с учётками. Рейтинг растёт за победы, турнир и чужую сторону.">
      {!CLOUD_ENABLED ? (
        <Card>
          <Txt variant="muted">Это офлайн-версия: общей таблицы нет, свой рейтинг смотри в замке.</Txt>
        </Card>
      ) : error ? (
        <Card>
          <Txt color={colors.red}>{error}</Txt>
          <Button title="Ещё раз" variant="secondary" small onPress={retry} style={styles.retry} />
        </Card>
      ) : !list ? (
        <Txt variant="muted" center>
          Спрашиваю у писаря…
        </Txt>
      ) : list.length === 0 ? (
        <Card>
          <Txt variant="muted">Пока пусто: никто не записался. Заведи учётку — будешь первым.</Txt>
        </Card>
      ) : (
        <Card>
          {list.map((f, i) => (
            <View key={`${f.name}-${i}`} style={[styles.row, f.name === me && styles.mine]}>
              <Txt variant="mono" color={i < 3 ? colors.gold : colors.textDim} style={styles.place}>
                {i + 1}
              </Txt>
              <Portrait seed={f.name} race={raceOf(f.race)} size={36} tight />
              <View style={styles.flex}>
                <View style={styles.name}>
                  <Txt bold numberOfLines={1}>
                    {f.name}
                  </Txt>
                  <SideBadge side={sideOf(f.side)} />
                </View>
                <Txt variant="small">
                  {f.level} ур. · {rankFor(f.rating)}
                </Txt>
              </View>
              <Txt variant="gold">{f.rating}</Txt>
            </View>
          ))}
        </Card>
      )}
    </PublicPage>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  mine: { backgroundColor: colors.bgElevated },
  place: { width: 24, textAlign: 'right' },
  name: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  retry: { alignSelf: 'flex-start' },
});
