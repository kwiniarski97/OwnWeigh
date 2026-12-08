import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { useAppTheme } from '../theme/theme';

const PIN_LENGTH = 6;
const ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

type Props = {
  onComplete: (pin: string) => void;
  disabled?: boolean;
  error?: string | null;
  testID?: string;
};

export function PinPad({ onComplete, disabled, error, testID }: Props) {
  const theme = useAppTheme();
  const [digits, setDigits] = useState('');

  function press(d: string) {
    if (disabled) return;
    const next = digits + d;
    if (next.length < PIN_LENGTH) {
      setDigits(next);
      return;
    }
    setDigits('');
    onComplete(next);
  }

  const key = (
    id: string,
    label: string | null,
    onPress: () => void,
    content?: React.ReactNode,
  ) => (
    <Pressable
      key={id}
      testID={`pin-key-${id}`}
      accessibilityRole="button"
      accessibilityLabel={label ?? undefined}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 72,
        height: 72,
        borderRadius: 36,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.surfaceVariant : 'transparent',
        opacity: disabled ? 0.4 : 1,
      })}
    >
      {content ?? <Text variant="headlineMedium">{label}</Text>}
    </Pressable>
  );

  return (
    <View testID={testID} style={{ alignItems: 'center', gap: 16 }}>
      <View style={{ flexDirection: 'row', gap: 14, height: 20 }}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View
            key={i}
            style={{
              width: 14,
              height: 14,
              borderRadius: 7,
              borderWidth: 2,
              borderColor: error ? theme.colors.error : theme.colors.primary,
              backgroundColor: i < digits.length ? theme.colors.primary : 'transparent',
            }}
          />
        ))}
      </View>
      <Text variant="bodyMedium" style={{ color: theme.colors.error, minHeight: 20 }}>
        {error ?? ''}
      </Text>
      {ROWS.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 20 }}>
          {row.map((d) => key(d, d, () => press(d)))}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 20 }}>
        <View style={{ width: 72, height: 72 }} />
        {key('0', '0', () => press('0'))}
        {key(
          'back',
          null,
          () => setDigits((d) => d.slice(0, -1)),
          <Icon source="backspace-outline" size={28} color={theme.colors.onSurface} />,
        )}
      </View>
    </View>
  );
}
