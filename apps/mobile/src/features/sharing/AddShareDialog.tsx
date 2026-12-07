import { useState } from 'react';
import { Button, HelperText, TextInput } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import type { Category, ShareDto } from '@ow/shared';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../api/client';
import { CategoryChecks } from './CategoryChecks';
import { addShareFlow, DEFAULT_SHARE_CATEGORIES } from './share-flow';

type Props = {
  visible: boolean;
  api: ApiClient | null;
  disabled: boolean;
  onDismiss: () => void;
  onAdded: (share: ShareDto) => void;
};

export function AddShareDialog({ visible, api, disabled, onDismiss, onAdded }: Props) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [categories, setCategories] = useState<Category[]>(() => [...DEFAULT_SHARE_CATEGORIES]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = email.includes('@') && categories.length > 0;

  function close() {
    setEmail('');
    setCategories([...DEFAULT_SHARE_CATEGORIES]);
    setError(null);
    onDismiss();
  }

  async function submit() {
    if (!api) return;
    setBusy(true);
    setError(null);
    try {
      const r = await addShareFlow(api, email, categories);
      if (r.ok) {
        setEmail('');
        setCategories([...DEFAULT_SHARE_CATEGORIES]);
        onAdded(r.share);
      } else {
        setError(r.code === 'offline' ? t('sharing.needsConnection') : t(`errors.${r.code}`));
      }
    } catch {
      setError(t('errors.INTERNAL'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog visible={visible} onDismiss={close}>
      <Dialog.Title>{t('sharing.addTitle')}</Dialog.Title>
      <Dialog.Content>
        <TextInput
          mode="outlined"
          label={t('sharing.emailLabel')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <CategoryChecks value={categories} onChange={setCategories} disabled={busy} />
        <HelperText type="info" visible>
          {t('sharing.categoriesHint')}
        </HelperText>
        <HelperText type="error" visible={error !== null}>
          {error ?? ''}
        </HelperText>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={close}>{t('common.cancel')}</Button>
        <Button onPress={() => void submit()} disabled={!valid || busy || disabled}>
          {t('sharing.addConfirm')}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}
