import { View } from 'react-native';
import { Checkbox, HelperText } from 'react-native-paper';
import { CATEGORIES, type Category } from '@ow/shared';
import { useTranslation } from 'react-i18next';

type Props = { value: Category[]; onChange: (next: Category[]) => void; disabled?: boolean };

/** One checkbox per share category. */
export function CategoryChecks({ value, onChange, disabled }: Props) {
  const { t } = useTranslation();
  return (
    <View>
      {CATEGORIES.map((c) => (
        <View key={c}>
          <Checkbox.Item
            label={t(`sharing.categories.${c}`)}
            status={value.includes(c) ? 'checked' : 'unchecked'}
            disabled={disabled}
            onPress={() =>
              onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c])
            }
          />
          {c === 'photos' ? (
            <HelperText type="info" style={{ marginTop: -8 }}>
              {t('sharing.categories.photosHint')}
            </HelperText>
          ) : null}
        </View>
      ))}
    </View>
  );
}
