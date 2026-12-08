import { View } from 'react-native';
import { Switch, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useBlurSetting } from '../photos/blur-setting';
import { useAppTheme } from '../../theme/theme';
import { ScreenScrollView } from '../../ui/ScreenScrollView';

/** You → Zdjęcia: the per-phone blur switch. */
export function PhotosSettingsScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const [blur, setBlur] = useBlurSetting();
  return (
    <ScreenScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
      <Text variant="headlineSmall">{t('you.list.photos')}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <Text variant="titleMedium" style={{ flexShrink: 1 }}>
          {t('photos.settings.blur')}
        </Text>
        <Switch
          testID="photos-blur"
          accessibilityLabel={t('photos.settings.blur')}
          value={blur}
          onValueChange={setBlur}
        />
      </View>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('photos.settings.blurHint')}
      </Text>
    </ScreenScrollView>
  );
}
