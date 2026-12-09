import { useState } from 'react';
import { View } from 'react-native';
import { Button, HelperText, List, Text, TextInput } from 'react-native-paper';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { addCustomType, archiveType, restoreType } from '../measurements/types-repo';
import { useOwnMeasurementTypes } from '../measurements/use-measurement-types';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { flushListItem } from '../../ui/SectionHeader';

export function MeasurementTypesScreen() {
  const { account, db } = useSession();
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  return <TypesList db={db} me={account.userId} />;
}

function TypesList({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const { types } = useOwnMeasurementTypes(db, me);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<'name' | 'save' | null>(null);

  function run(action: () => void) {
    try {
      action();
      setProblem(null);
    } catch {
      setProblem('save');
    }
  }

  function onAdd() {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 60) {
      setProblem('name');
      return;
    }
    run(() => {
      addCustomType(db, me, trimmed, Date.now());
      setName('');
    });
  }

  return (
    <ScreenScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 24, gap: 8 }}
    >
      <Text variant="bodyMedium">{t('you.types.hint')}</Text>
      {types.map((type) => {
        const label = type.key ? t(`measurement.${type.key}`) : (type.customName ?? '');
        return (
          <List.Item
            key={type.id}
            {...flushListItem}
            title={label}
            description={
              type.archived
                ? t('you.types.archived')
                : type.key === null
                  ? t('you.types.customBadge')
                  : undefined
            }
            right={() => (
              <Button
                mode="text"
                onPress={() =>
                  run(() =>
                    type.archived
                      ? restoreType(db, me, type.id, Date.now())
                      : archiveType(db, me, type.id, Date.now()),
                  )
                }
              >
                {type.archived ? t('you.types.restore') : t('you.types.archive')}
              </Button>
            )}
          />
        );
      })}
      <View style={{ gap: 4, marginTop: 12 }}>
        <TextInput
          mode="outlined"
          testID="types-name"
          label={t('you.types.customName')}
          value={name}
          onChangeText={setName}
          onSubmitEditing={onAdd}
          returnKeyType="done"
          error={problem === 'name'}
        />
        <HelperText type="error" visible={problem !== null}>
          {problem === 'name' ? t('you.types.nameError') : t('you.types.saveFailed')}
        </HelperText>
        <Button mode="contained-tonal" icon="plus" testID="types-add" onPress={onAdd}>
          {t('you.types.add')}
        </Button>
      </View>
    </ScreenScrollView>
  );
}
