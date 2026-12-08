import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/Card';
import { PublicPage } from '@/components/PublicPage';
import { Txt } from '@/components/Txt';
import { CLOUD_ENABLED } from '@/net/cloud';
import { colors, spacing } from '@/ui/theme';

function Line({ head, children }: { head: string; children: string }) {
  return (
    <View style={styles.line}>
      <Txt bold color={colors.gold}>
        {head}
      </Txt>
      <Txt variant="muted">{children}</Txt>
    </View>
  );
}

/** «Об игре»: как устроен бой и чем заняться. Цифры — те же, что в `game/formulas.ts`. */
export default function AboutScreen() {
  return (
    <PublicPage title="Об игре" subtitle="Пошаговые драки в позднем средневековье. Первое правило: бей первым.">
      <Card title="Бой">
        <Line head="Раунд">Оба одновременно выбирают, куда бить (голова, корпус, живот, пояс, ноги) и что закрыть — блок держит две соседние зоны.</Line>
        <Line head="Исход удара">Попал в блок — мимо. Не попал в блок — соперник может увернуться. Крит удваивает урон, режет броню вдвое и иногда пробивает блок.</Line>
        <Line head="Ничья">Если оба падают в одном раунде.</Line>
      </Card>

      <Card title="Боец">
        <Line head="Сила">Урон.</Line>
        <Line head="Ловкость">Уворот и защита от критов.</Line>
        <Line head="Интуиция">Криты и защита от уворотов.</Line>
        <Line head="Выносливость">Здоровье. Восстанавливается само, полностью — за восемь минут.</Line>
        <Txt variant="small">За каждый уровень — три очка характеристик, на чётных уровнях — умение на выбор.</Txt>
      </Card>

      <Card title="Чем заняться">
        <Line head="Арена">Бои с соперниками своего уровня, слабее и сильнее. За победу — опыт и кредиты.</Line>
        <Line head="Город">Магазин, кузница (ремонт и заточка), лекарь, шахта со сменами, пивная с заданиями, замок с турниром.</Line>
        <Line head="Мир">Дюжина мест на карте: леса и болота с добычей, Брод за перевалом, столицы рас, склеп с нежитью.</Line>
        <Line head="Стороны">Корона против Вольницы: за победы над чужими — очки в войне сторон и рейтинг.</Line>
      </Card>

      <Card title="Учётка">
        {CLOUD_ENABLED ? (
          <>
            <Txt variant="muted">Логин и пароль нужны, чтобы боец хранился на сервере: зайдёшь с телефона и с компьютера — боец тот же.</Txt>
            <Txt variant="muted">Почту не спрашиваем, поэтому пароль не восстановить. Запиши его.</Txt>
          </>
        ) : (
          <Txt variant="muted">Это офлайн-версия: боец хранится на этом устройстве, учётки нет.</Txt>
        )}
      </Card>
    </PublicPage>
  );
}

const styles = StyleSheet.create({
  line: { gap: 2, paddingVertical: spacing.xs },
});
