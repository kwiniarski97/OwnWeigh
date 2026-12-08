import { View } from 'react-native';
import { Icon, type MD3Theme } from 'react-native-paper';
import type { TimelineKind } from '../features/timeline/items';
import { useAppTheme } from '../theme/theme';

export const KIND_ICON: Record<TimelineKind, string> = {
  weight: 'scale-bathroom',
  measurement: 'tape-measure',
  shot: 'needle',
  checkin: 'emoticon-happy-outline',
  dose_change: 'arrow-up-bold-circle-outline',
  photo: 'camera-outline',
};

/**
 * Tonal container per kind, grouped by meaning: body numbers on primary, medication on tertiary,
 * how you feel and look on secondary. Same mapping wherever an entry is listed.
 */
type Tone = 'primary' | 'secondary' | 'tertiary';
const KIND_TONE: Record<TimelineKind, Tone> = {
  weight: 'primary',
  measurement: 'primary',
  shot: 'tertiary',
  dose_change: 'tertiary',
  checkin: 'secondary',
  photo: 'secondary',
};

function toneColors(theme: MD3Theme, tone: Tone): { bg: string; fg: string } {
  switch (tone) {
    case 'primary':
      return { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer };
    case 'secondary':
      return { bg: theme.colors.secondaryContainer, fg: theme.colors.onSecondaryContainer };
    case 'tertiary':
      return { bg: theme.colors.tertiaryContainer, fg: theme.colors.onTertiaryContainer };
  }
}

/** 40 dp rounded tile with the entry kind's icon, used by list rows on Today and Timeline. */
export function KindTile({ kind }: { kind: TimelineKind }) {
  const theme = useAppTheme();
  const { bg, fg } = toneColors(theme, KIND_TONE[kind]);
  return (
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
      }}
    >
      <Icon source={KIND_ICON[kind]} size={20} color={fg} />
    </View>
  );
}
