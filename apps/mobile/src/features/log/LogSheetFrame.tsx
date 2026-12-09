import type { ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { Button, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useLayoutTransition } from '../../theme/entering';
import { SHEET_HANDLE_HEIGHT, useSheetDirty } from '../../ui/sheet-context';
import { useKeyboardTop } from '../../ui/use-keyboard-top';
import { DeleteEntryButton, type DeletableEntry } from './DeleteEntryButton';

type Props = {
  title: string;
  onSave: () => void;
  saveDisabled: boolean;
  /**
   * The form's values as plain data. Once they differ from the first ones, closing the sheet
   * without saving (swipe, scrim, Back, close button) asks first.
   */
  values: unknown;
  /** Set when editing one of my existing entries: adds a Delete action under Save. */
  deleteEntry?: DeletableEntry;
  children: ReactNode;
};

/** Shared layout of the log sheets: title, fields, save button. Lives inside a `BottomSheet`. */
export function LogSheetFrame({
  title,
  onSave,
  saveDisabled,
  values,
  deleteEntry,
  children,
}: Props) {
  const { t } = useTranslation();
  useSheetDirty(values);
  // Content that grows after the first render (measurement types load later) animates its height.
  const layout = useLayoutTransition();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardTop = useKeyboardTop();
  // The sheet sizes itself from its children, so a ScrollView without a cap just grows past the
  // screen or under the keyboard and has nothing to scroll. Cap it to the visible area.
  const maxHeight = (keyboardTop ?? height) - insets.top - 16 - SHEET_HANDLE_HEIGHT;
  return (
    <Animated.ScrollView
      layout={layout}
      style={{ maxHeight }}
      keyboardShouldPersistTaps="handled"
      // The sheet reaches the bottom edge, behind the navigation bar (the keyboard covers it).
      contentContainerStyle={{
        paddingHorizontal: 24,
        paddingBottom: 24 + (keyboardTop === null ? insets.bottom : 0),
        gap: 12,
      }}
    >
      <Text variant="titleLarge">{title}</Text>
      {children}
      <Button mode="contained" testID="log-save" onPress={onSave} disabled={saveDisabled}>
        {t('common.save')}
      </Button>
      {deleteEntry ? <DeleteEntryButton entry={deleteEntry} /> : null}
    </Animated.ScrollView>
  );
}
