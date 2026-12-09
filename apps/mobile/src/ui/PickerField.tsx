import { useState } from 'react';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Pressable, View } from 'react-native';
import { Button, List, TextInput } from 'react-native-paper';
import { flushListItem } from './SectionHeader';
import { formatDate, formatTime } from '../i18n/format';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** 'YYYY-MM-DD' -> local Date at noon (safe from DST edges). */
export function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function toLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseTime(s: string): Date {
  const [h, m] = s.split(':').map(Number) as [number, number];
  const date = new Date(2000, 0, 1, h, m, 0, 0);
  return Number.isNaN(date.getTime()) ? new Date(2000, 0, 1, 12, 0, 0, 0) : date;
}

type Props = { label: string; value: string; onChange: (v: string) => void };
type FieldProps = Props & { testID?: string; error?: boolean };

function PickerButton(
  props: FieldProps & { mode: 'date' | 'time'; row?: boolean; field?: boolean },
) {
  const [open, setOpen] = useState(false);
  const date = props.mode === 'date' ? parseLocalDate(props.value) : parseTime(props.value);
  function onPick(e: DateTimePickerEvent, picked?: Date) {
    setOpen(false);
    if (e.type !== 'set' || !picked) return;
    props.onChange(
      props.mode === 'date'
        ? toLocalDate(picked)
        : `${pad(picked.getHours())}:${pad(picked.getMinutes())}`,
    );
  }
  const shown = props.mode === 'date' ? formatDate(date) : formatTime(date);
  return (
    <>
      {props.field ? (
        <Pressable
          testID={props.testID}
          accessibilityRole="button"
          accessibilityLabel={`${props.label}: ${shown}`}
          onPress={() => setOpen(true)}
        >
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <TextInput
              mode="outlined"
              label={props.label}
              value={shown}
              error={props.error}
              editable={false}
              right={<TextInput.Icon icon="calendar" />}
            />
          </View>
        </Pressable>
      ) : props.row ? (
        <List.Item
          testID={props.testID}
          title={`${props.label} · ${shown}`}
          // Flush with the parent's padding, which sets the screen's content edge.
          {...flushListItem}
          right={(p) => (
            <List.Icon {...p} icon={props.mode === 'date' ? 'calendar-outline' : 'clock-outline'} />
          )}
          accessibilityRole="button"
          onPress={() => setOpen(true)}
        />
      ) : (
        <Button
          mode="outlined"
          icon={props.mode === 'date' ? 'calendar' : 'clock-outline'}
          onPress={() => setOpen(true)}
        >
          {`${props.label}: ${shown}`}
        </Button>
      )}
      {open ? <DateTimePicker value={date} mode={props.mode} is24Hour onChange={onPick} /> : null}
    </>
  );
}

/** Native date picker; value is a local 'YYYY-MM-DD'. */
export function DateField(props: Props) {
  return <PickerButton {...props} mode="date" />;
}

/** The date as a list row, "Pierwszy dzień · 15.06.2026"; the date twin of `TimeRow`. */
export function DateRow(props: FieldProps) {
  return <PickerButton {...props} mode="date" row />;
}

/** A date as a read-only outlined field with a calendar icon, for forms made of text fields. */
export function DateInputField(props: FieldProps) {
  return <PickerButton {...props} mode="date" field />;
}

/** Native time picker; value is a local 'HH:mm'. */
export function TimeField(props: Props) {
  return <PickerButton {...props} mode="time" />;
}

/** The time as a list row, "Godzina · 07:30"; tapping it opens the native time picker. */
export function TimeRow(props: FieldProps) {
  return <PickerButton {...props} mode="time" row />;
}
