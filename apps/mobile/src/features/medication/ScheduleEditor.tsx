import { View } from 'react-native';
import { Chip, HelperText, SegmentedButtons, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import type { Schedule } from '@wr/shared';
import { DateField, TimeField } from '../../ui/PickerField';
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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {WEEKDAYS.map((d) => (
            <Chip
              key={d}
              selected={value.weekday === d}
              showSelectedOverlay
              onPress={() => onChange({ ...value, weekday: d })}
            >
              {t(`schedule.weekdayShort.${d}`)}
            </Chip>
          ))}
        </View>
      ) : (
        <>
          <NInput n={value.n} onChange={(n) => onChange({ ...value, n })} />
          <DateField
            label={t('schedule.anchorDate')}
            value={value.anchorDate}
            onChange={(anchorDate) => onChange({ ...value, anchorDate })}
          />
        </>
      )}
      <TimeField
        label={t('schedule.time')}
        value={value.time}
        onChange={(time) => onChange({ ...value, time })}
      />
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
