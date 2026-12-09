import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { Button, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useEntering, useLayoutTransition } from '../../theme/entering';
import { DeleteEntryButton, type DeletableEntry } from './DeleteEntryButton';

type Props = {
  title: string;
  onSave: () => void;
  saveDisabled: boolean;
  /** Set when editing one of my existing entries: adds a Delete action under Save. */
  deleteEntry?: DeletableEntry;
  children: ReactNode;
};

/** Top of the on-screen keyboard in window coordinates, or null while it is hidden. */
function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setTop(e.endCoordinates.screenY));
    const hide = Keyboard.addListener('keyboardDidHide', () => setTop(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return top;
}

/** Shared layout of the log sheets: title, fields, save button. */
export function LogSheetFrame({ title, onSave, saveDisabled, deleteEntry, children }: Props) {
  const { t } = useTranslation();
  const entering = useEntering();
  // Content that grows while the entering animation runs (measurement types load after the first
  // render) otherwise keeps its first height on Fabric, cutting the sheet off.
  const layout = useLayoutTransition();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardTop = useKeyboardTop();
  // A fitToContents sheet sizes itself from its children, so a ScrollView without a cap just grows past
  // the screen or under the keyboard and has nothing to scroll. Cap it to the visible area.
  const maxHeight = (keyboardTop ?? height) - insets.top - 16;
  return (
    <Animated.ScrollView
      entering={entering}
      layout={layout}
      style={{ maxHeight }}
      keyboardShouldPersistTaps="handled"
      // The sheet reaches the bottom edge, behind the navigation bar.
      contentContainerStyle={{ padding: 24, paddingBottom: 24 + insets.bottom, gap: 12 }}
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
