import type { ReactNode } from 'react';
import Animated from 'react-native-reanimated';
import { Button, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useEntering } from '../../theme/entering';

type Props = {
  title: string;
  onSave: () => void;
  saveDisabled: boolean;
  children: ReactNode;
};

/** Shared layout of the log sheets: title, fields, save button. */
export function LogSheetFrame({ title, onSave, saveDisabled, children }: Props) {
  const { t } = useTranslation();
  const entering = useEntering();
  return (
    <Animated.ScrollView
      entering={entering}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 24, gap: 12 }}
    >
      <Text variant="titleLarge">{title}</Text>
      {children}
      <Button mode="contained" testID="log-save" onPress={onSave} disabled={saveDisabled}>
        {t('common.save')}
      </Button>
    </Animated.ScrollView>
  );
}
