import { View } from 'react-native';
import { SegmentedButtons } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useViewingPerson } from '../features/viewing/ViewingPersonContext';
import { useSession } from '../auth/session';
import { useVisibility } from '../sync/status';

const ME = '__me__';

/** "Ja" plus everyone who shares with me. Hidden when nobody does. */
export function PersonSwitcher() {
  const { t } = useTranslation();
  const { account } = useSession();
  const visibility = useVisibility();
  const viewing = useViewingPerson();
  if (!account || visibility.length === 0) return null;
  return (
    <View accessibilityLabel={t('viewing.switcher')}>
      <SegmentedButtons
        value={viewing.isMe ? ME : viewing.ownerId}
        onValueChange={(v) => viewing.select(v === ME ? account.userId : v)}
        buttons={[
          { value: ME, label: t('viewing.me'), showSelectedCheck: true },
          ...visibility.map((v) => ({
            value: v.ownerId,
            label: v.displayName,
            showSelectedCheck: true,
          })),
        ]}
      />
    </View>
  );
}
