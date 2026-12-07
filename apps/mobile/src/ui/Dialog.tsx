import type { ComponentProps } from 'react';
import { Dialog as PaperDialog } from 'react-native-paper';
import { shape } from '../theme/tokens';

type Props = ComponentProps<typeof PaperDialog>;

/**
 * Paper sizes a dialog's corners as 7 × theme.roundness (28 at the MD3 default of 4). Our roundness is 16,
 * which would make 112 and turn the dialog into an oval its content overflows, so the radius is set here.
 */
function AppDialog({ style, ...props }: Props) {
  return <PaperDialog style={[{ borderRadius: shape.lg }, style]} {...props} />;
}

AppDialog.Title = PaperDialog.Title;
AppDialog.Content = PaperDialog.Content;
AppDialog.Actions = PaperDialog.Actions;
AppDialog.ScrollArea = PaperDialog.ScrollArea;
AppDialog.Icon = PaperDialog.Icon;

export { AppDialog as Dialog };
