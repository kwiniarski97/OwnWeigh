import { Pressable, View } from 'react-native';
import { HelperText, SegmentedButtons, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import type { Schedule } from '@ow/shared';
import { useAppTheme } from '../../theme/theme';
import { DateRow, TimeRow } from '../../ui/PickerField';
import { todayLocalDate } from '../profile/profile-repo';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

type Props = { value: Schedule; onChange: (s: Schedule) => void };

/** Switching type keeps the chosen time; defaults: Sunday / every 7 days from today. */
function switchType(value: Schedule, type: Schedule['type']): Schedule {
  if (value.type === type) return value;
  return type === 'weekly'
    ? { type: 'weekly', weekday: 7, time: value.time }
    : { type: 'every_n_days', n: 7, anchorDate: todayLocalDate(), time: value.time };
}

export function ScheduleEditor({ value, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: 8 }}>
      <SegmentedButtons
        value={value.type}
        onValueChange={(v) => onChange(switchType(value, v))}
        buttons={[
          { value: 'weekly', label: t('schedule.weekly') },
          { value: 'every_n_days', label: t('schedule.everyNDays') },
        ]}
      />
      {value.type === 'weekly' ? (
        <WeekdayRow
          weekday={value.weekday}
          onChange={(weekday) => onChange({ ...value, weekday })}
        />
      ) : (
        <>
          <NInput n={value.n} onChange={(n) => onChange({ ...value, n })} />
          <DateRow
            testID="schedule-anchorDate"
            label={t('schedule.anchorDate')}
            value={value.anchorDate}
            onChange={(anchorDate) => onChange({ ...value, anchorDate })}
          />
        </>
      )}
      <TimeRow
        label={t('schedule.time')}
        value={value.time}
        onChange={(time) => onChange({ ...value, time })}
      />
    </View>
  );
}

/** Seven equal toggles in one row, each at least 48dp tall; exactly one is selected. */
export function WeekdayRow({
  weekday,
  onChange,
}: {
  weekday: number;
  onChange: (d: number) => void;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="radiogroup">
      {WEEKDAYS.map((d) => {
        const selected = weekday === d;
        return (
          <Pressable
            key={d}
            testID={`weekday-${d}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={t(`schedule.weekdayLong.${d}`)}
            onPress={() => onChange(d)}
            android_ripple={{ color: theme.colors.onSurfaceVariant, borderless: false }}
            style={{
              flex: 1,
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 12,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: selected ? theme.colors.secondaryContainer : theme.colors.outlineVariant,
              backgroundColor: selected ? theme.colors.secondaryContainer : 'transparent',
            }}
          >
            <Text
              variant="labelLarge"
              numberOfLines={1}
              style={{
                color: selected ? theme.colors.onSecondaryContainer : theme.colors.onSurface,
              }}
            >
              {t(`schedule.weekdayShort.${d}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Free typing: an empty or out-of-range field leaves n at 0, which validation rejects with a message. */
function NInput({ n, onChange }: { n: number; onChange: (n: number) => void }) {
  const { t } = useTranslation();
  const invalid = !Number.isInteger(n) || n < 1 || n > 365;
  return (
    <>
      <TextInput
        mode="outlined"
        label={t('schedule.everyN')}
        value={n === 0 ? '' : String(n)}
        keyboardType="number-pad"
        error={invalid}
        onChangeText={(v) => onChange(/^\d{1,3}$/.test(v) ? Number(v) : 0)}
      />
      <HelperText type="error" visible={invalid}>
        {t('schedule.errors.n')}
      </HelperText>
    </>
  );
}
