import { useState } from 'react';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Button } from 'react-native-paper';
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

function PickerButton(props: Props & { mode: 'date' | 'time' }) {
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
  return (
    <>
      <Button
        mode="outlined"
        icon={props.mode === 'date' ? 'calendar' : 'clock-outline'}
        onPress={() => setOpen(true)}
      >
        {`${props.label}: ${props.mode === 'date' ? formatDate(date) : formatTime(date)}`}
      </Button>
      {open ? <DateTimePicker value={date} mode={props.mode} is24Hour onChange={onPick} /> : null}
    </>
  );
}

/** Native date picker; value is a local 'YYYY-MM-DD'. */
export function DateField(props: Props) {
  return <PickerButton {...props} mode="date" />;
}

/** Native time picker; value is a local 'HH:mm'. */
export function TimeField(props: Props) {
  return <PickerButton {...props} mode="time" />;
}
