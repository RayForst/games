import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/Card';
import { Portrait } from '@/components/Portrait';
import { PublicPage } from '@/components/PublicPage';
import { Txt } from '@/components/Txt';
import { CAPITALS_BY_ID, racesOf, SIDES, STAT_LABELS } from '@/game';
import { colors, radius, sideColors, spacing } from '@/ui/theme';

/** «Мир»: две стороны и шесть рас — те же данные, что на экране создания бойца (`game/races.ts`). */
export default function LoreScreen() {
  return (
    <PublicPage title="Мир" subtitle="Две стороны, шесть рас. Сторону и расу выбираешь при создании бойца; перебежать можно у князя.">
      {SIDES.map((side) => {
        const color = sideColors[side.id];
        return (
          <Card key={side.id} style={{ borderColor: color }}>
            <Txt variant="heading" color={color}>
              {side.name} · {side.folk}
            </Txt>
            <Txt variant="muted">{side.description}</Txt>
            <Txt variant="small" style={styles.motto}>
              «{side.motto}»
            </Txt>
            {racesOf(side.id).map((r) => (
              <View key={r.id} style={styles.race}>
                <Portrait seed={r.nickname} race={r.id} size={56} tight />
                <View style={styles.flex}>
                  <View style={styles.raceHead}>
                    <Txt bold>{r.name}</Txt>
                    <Txt variant="small" color={colors.gold}>
                      +1 {STAT_LABELS[r.stat].toLowerCase()} · {r.trait.description}
                    </Txt>
                  </View>
                  <Txt variant="small">{r.description}</Txt>
                  <Txt variant="small" color={colors.textDim}>
                    {CAPITALS_BY_ID[r.capital].name}: {CAPITALS_BY_ID[r.capital].description}
                  </Txt>
                </View>
              </View>
            ))}
          </Card>
        );
      })}
    </PublicPage>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  motto: { fontStyle: 'italic' },
  race: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgElevated,
  },
  raceHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
});
