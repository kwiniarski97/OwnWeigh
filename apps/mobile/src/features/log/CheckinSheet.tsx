import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Chip, HelperText, SegmentedButtons, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { SIDE_EFFECT_TAGS, sideEffectFields, type SideEffectTag } from '@ow/shared';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { ButtonGroup } from '../../ui/ButtonGroup';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import { getOwnCheckin, saveCheckin, updateCheckin, type SideEffectInput } from './checkin-repo';
import { toEpoch, toTime } from './datetime';
import { LogSheetFrame } from './LogSheetFrame';
import { useCloseSheet } from '../../ui/sheet-context';

const MOODS = [
  { value: 1, icon: 'emoticon-cry-outline' },
  { value: 2, icon: 'emoticon-sad-outline' },
  { value: 3, icon: 'emoticon-neutral-outline' },
  { value: 4, icon: 'emoticon-happy-outline' },
  { value: 5, icon: 'emoticon-excited-outline' },
] as const;
const SEVERITIES = [1, 2, 3] as const;
type Severity = (typeof SEVERITIES)[number];

export function CheckinSheet({ editId }: { editId?: string }) {
  const { account, db } = useSession();
  if (!account || !db) return null;
  return <CheckinForm db={db} me={account.userId} editId={editId} />;
}

type Initial = {
  at: Date;
  mood: number;
  note: string;
  chosen: Partial<Record<SideEffectTag, Severity>>;
  customName: string;
  found: boolean;
};

function initialValues(db: AppDb, me: string, editId: string | undefined): Initial {
  const empty: Initial = {
    at: new Date(),
    mood: 0,
    note: '',
    chosen: {},
    customName: '',
    found: true,
  };
  if (editId === undefined) return empty;
  const row = getOwnCheckin(db, me, editId);
  if (row === null) return { ...empty, found: false };
  const chosen: Initial['chosen'] = {};
  let customName = '';
  for (const s of row.sideEffects) {
    const tag = s.tag as SideEffectTag;
    chosen[tag] = s.severity as Severity;
    if (tag === 'custom') customName = s.customName ?? '';
  }
  return {
    at: new Date(row.at),
    mood: row.mood,
    note: row.note ?? '',
    chosen,
    customName,
    found: true,
  };
}

function CheckinForm({ db, me, editId }: { db: AppDb; me: string; editId?: string }) {
  const { t } = useTranslation();
  const close = useCloseSheet();
  const [initial] = useState(() => initialValues(db, me, editId));
  const [mood, setMood] = useState(initial.mood);
  const [chosen, setChosen] = useState(initial.chosen);
  const [customName, setCustomName] = useState(initial.customName);
  const [date, setDate] = useState(() => toLocalDate(initial.at));
  const [time, setTime] = useState(() => toTime(initial.at));
  const [note, setNote] = useState(initial.note);
  const [saveFailed, setSaveFailed] = useState(false);
  const inFlight = useRef(false);

  const customOn = chosen.custom !== undefined;
  const customValid = !customOn || sideEffectFields.customName.safeParse(customName.trim()).success;
  const saveDisabled = mood === 0 || !customValid || !initial.found;

  function toggle(tag: SideEffectTag) {
    setChosen((c) => {
      const next = { ...c };
      if (next[tag] === undefined) next[tag] = 1;
      else delete next[tag];
      return next;
    });
  }

  function onSave() {
    if (inFlight.current || saveDisabled) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      const sideEffects: SideEffectInput[] = SIDE_EFFECT_TAGS.flatMap((tag) => {
        const severity = chosen[tag];
        if (severity === undefined) return [];
        return [
          tag === 'custom' ? { tag, customName: customName.trim(), severity } : { tag, severity },
        ];
      });
      const input = {
        at: toEpoch(date, time),
        mood,
        note: note.trim() === '' ? null : note.trim(),
        sideEffects,
      };
      if (editId === undefined) saveCheckin(db, me, input, Date.now());
      else updateCheckin(db, me, editId, input, Date.now());
      close();
    } catch {
      setSaveFailed(true);
      inFlight.current = false;
    }
  }

  return (
    <LogSheetFrame
      title={t('log.checkin.title')}
      onSave={onSave}
      values={{ mood, chosen, customName, date, time, note }}
      saveDisabled={saveDisabled}
      deleteEntry={
        editId === undefined || !initial.found ? undefined : { kind: 'checkin', id: editId }
      }
    >
      <Text variant="labelLarge">{t('log.checkin.mood')}</Text>
      <ButtonGroup
        wrap
        label={t('log.checkin.mood')}
        selectedKey={mood === 0 ? undefined : String(mood)}
        items={MOODS.map((m) => ({
          key: String(m.value),
          label: t(`log.checkin.moods.${m.value}`),
          icon: m.icon,
          onPress: () => setMood(m.value),
        }))}
      />
      <Text variant="labelLarge">{t('log.checkin.sideEffects')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SIDE_EFFECT_TAGS.map((tag) => (
          <Chip
            key={tag}
            testID={`tag-${tag}`}
            selected={chosen[tag] !== undefined}
            onPress={() => toggle(tag)}
          >
            {t(`sideEffect.${tag}`)}
          </Chip>
        ))}
      </View>
      {SIDE_EFFECT_TAGS.map((tag) => {
        const severity = chosen[tag];
        if (severity === undefined) return null;
        return (
          <View key={tag} style={{ gap: 8 }}>
            <Text variant="bodyMedium">{t(`sideEffect.${tag}`)}</Text>
            {tag === 'custom' ? (
              <TextInput
                testID="custom-name-input"
                mode="outlined"
                label={t('log.checkin.customName')}
                value={customName}
                onChangeText={setCustomName}
                maxLength={60}
              />
            ) : null}
            {tag === 'custom' ? (
              <HelperText type="error" visible={!customValid}>
                {t('log.checkin.customNameRequired')}
              </HelperText>
            ) : null}
            <SegmentedButtons
              value={String(severity)}
              onValueChange={(v) => setChosen((c) => ({ ...c, [tag]: Number(v) as Severity }))}
              buttons={SEVERITIES.map((sv) => ({
                value: String(sv),
                label: t(`log.checkin.severities.${sv}`),
                accessibilityLabel: `${t('log.checkin.severity', { name: t(`sideEffect.${tag}`) })}: ${t(`log.checkin.severities.${sv}`)}`,
                testID: `severity-${tag}-${sv}`,
              }))}
            />
          </View>
        );
      })}
      <DateField label={t('log.date')} value={date} onChange={setDate} />
      <TimeField label={t('log.time')} value={time} onChange={setTime} />
      <TextInput
        testID="note-input"
        mode="outlined"
        label={t('log.note')}
        value={note}
        onChangeText={setNote}
        maxLength={2000}
        multiline
      />
      <HelperText type="error" visible={!initial.found || saveFailed}>
        {t(initial.found ? 'log.saveFailed' : 'log.notFound')}
      </HelperText>
    </LogSheetFrame>
  );
}
