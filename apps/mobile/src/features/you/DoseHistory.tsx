import { useState } from 'react';
import { View } from 'react-native';
import { Button, HelperText, IconButton, List, Portal, Text, TextInput } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../theme/theme';
import { SectionHeader, flushListItem } from '../../ui/SectionHeader';
import type { AppDb } from '../../db/schema';
import { formatDate, formatMg } from '../../i18n/format';
import { DateField, toLocalDate } from '../../ui/PickerField';
import {
  deleteDoseChange,
  sortDoseHistory,
  startOfDay,
  updateDoseChange,
  validateDoseInput,
} from '../medication/medication-repo';
import { useDoseChanges } from '../medication/use-medication';

type DoseRow = ReturnType<typeof useDoseChanges>['doseChanges'][number];

/** Dose changes of one medication, newest first, each editable; the earliest one cannot be removed. */
export function DoseHistory({
  db,
  me,
  medicationId,
}: {
  db: AppDb;
  me: string;
  medicationId: string;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { doseChanges } = useDoseChanges(db, medicationId);
  const [editing, setEditing] = useState<DoseRow | null>(null);
  const [deleting, setDeleting] = useState<DoseRow | null>(null);
  const [failed, setFailed] = useState(false);

  const sorted = sortDoseHistory(doseChanges);
  const earliestId = sorted[sorted.length - 1]?.id;

  function confirmDelete() {
    if (!deleting) return;
    try {
      deleteDoseChange(db, me, deleting.id, Date.now());
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setDeleting(null);
  }

  return (
    <View>
      <SectionHeader inset={false} top={8}>
        {t('you.medications.history')}
      </SectionHeader>
      {sorted.map((d) => (
        <List.Item
          key={d.id}
          {...flushListItem}
          title={t('you.medications.doseRow', {
            dose: formatMg(d.doseMg),
            date: formatDate(new Date(d.effectiveFrom)),
          })}
          // The icons leave the title little room; at large font scales it wraps instead of cutting the date.
          titleNumberOfLines={3}
          description={d.id === earliestId ? t('you.medications.firstDoseNote') : undefined}
          descriptionNumberOfLines={3}
          right={() => (
            <View style={{ flexDirection: 'row' }}>
              <IconButton
                icon="pencil-outline"
                accessibilityLabel={t('you.medications.editDose')}
                onPress={() => setEditing(d)}
              />
              {d.id === earliestId ? (
                // Keeps the pencil in the same column as on the rows that can be deleted: an IconButton is 40dp plus a 6dp margin on each side.
                <View style={{ width: 52, height: 52 }} />
              ) : (
                <IconButton
                  icon="delete-outline"
                  accessibilityLabel={t('you.medications.deleteDose')}
                  onPress={() => setDeleting(d)}
                />
              )}
            </View>
          )}
        />
      ))}
      {failed ? (
        <HelperText type="error" visible>
          {t('you.medications.saveFailed')}
        </HelperText>
      ) : null}
      <Portal>
        {editing ? (
          <EditDoseDialog
            key={editing.id}
            row={editing}
            onClose={() => setEditing(null)}
            onSave={(doseMg, effectiveFrom) => {
              try {
                updateDoseChange(db, me, editing.id, { doseMg, effectiveFrom }, Date.now());
                setFailed(false);
              } catch {
                setFailed(true);
              }
              setEditing(null);
            }}
          />
        ) : null}
        <Dialog visible={deleting !== null} onDismiss={() => setDeleting(null)}>
          <Dialog.Title>{t('you.medications.deleteTitle')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('you.medications.deleteBody')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDeleting(null)}>{t('common.cancel')}</Button>
            <Button onPress={confirmDelete} textColor={theme.colors.error}>
              {t('common.delete')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function EditDoseDialog({
  row,
  onSave,
  onClose,
}: {
  row: DoseRow;
  onSave: (doseMg: number, effectiveFrom: number) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(String(row.doseMg).replace('.', ','));
  const [date, setDate] = useState(toLocalDate(new Date(row.effectiveFrom)));
  const [invalid, setInvalid] = useState(false);

  function submit() {
    const dose = validateDoseInput(text);
    setInvalid(dose === null);
    if (dose !== null) onSave(dose, startOfDay(date));
  }

  return (
    <Dialog visible onDismiss={onClose}>
      <Dialog.Title>{t('you.medications.editDose')}</Dialog.Title>
      <Dialog.Content style={{ gap: 8 }}>
        <TextInput
          mode="outlined"
          label={t('onboarding.medication.doseMg')}
          value={text}
          keyboardType="decimal-pad"
          onChangeText={setText}
          error={invalid}
        />
        <HelperText type="error" visible={invalid}>
          {t('onboarding.medication.errors.dose')}
        </HelperText>
        <DateField label={t('you.medications.effectiveFrom')} value={date} onChange={setDate} />
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button onPress={submit}>{t('common.save')}</Button>
      </Dialog.Actions>
    </Dialog>
  );
}
