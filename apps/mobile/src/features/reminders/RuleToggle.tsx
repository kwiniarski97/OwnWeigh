import { View } from 'react-native';
import { Switch, Text } from 'react-native-paper';
import { ScheduleEditor } from '../medication/ScheduleEditor';
import type { RuleValue } from '../../reminders/rules-repo';

type Props = {
  label: string;
  testID: string;
  value: RuleValue;
  onChange: (v: RuleValue) => void;
};

/** A rule's on/off switch; the schedule editor shows while it is on. */
export function RuleToggle({ label, testID, value, onChange }: Props) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="titleMedium">{label}</Text>
        <Switch
          testID={testID}
          accessibilityLabel={label}
          value={value.enabled}
          onValueChange={(enabled) => onChange({ ...value, enabled })}
        />
      </View>
      {value.enabled ? (
        <ScheduleEditor
          value={value.schedule}
          onChange={(schedule) => onChange({ ...value, schedule })}
        />
      ) : null}
    </View>
  );
}
