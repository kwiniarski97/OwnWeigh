import { useEffect, useState } from 'react';
import { Button, HelperText } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import type { Category, ShareDto } from '@ow/shared';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../api/client';
import { CategoryChecks } from './CategoryChecks';
import { toFailure } from './share-flow';

type Props = {
  share: ShareDto | null;
  api: ApiClient | null;
  disabled: boolean;
  onDismiss: () => void;
  onSaved: () => void;
};

/** Changes the categories of an existing share. At least one stays checked; revoking is separate. */
export function EditShareDialog({ share, api, disabled, onDismiss, onSaved }: Props) {
  const { t } = useTranslation();
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCategories(share?.categories ?? []);
    setError(null);
  }, [share]);

  async function save() {
    if (!api || !share) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateShare(share.id, { categories });
      onSaved();
    } catch (e) {
      try {
        const f = toFailure(e);
        setError(f.code === 'offline' ? t('sharing.needsConnection') : t(`errors.${f.code}`));
      } catch {
        setError(t('errors.INTERNAL'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog visible={share !== null} onDismiss={onDismiss}>
      <Dialog.Title>
        {t('sharing.editTitle', { name: share?.recipientDisplayName ?? '' })}
      </Dialog.Title>
      <Dialog.Content>
        <CategoryChecks value={categories} onChange={setCategories} disabled={busy} />
        <HelperText type="info" visible={categories.length === 0}>
          {t('sharing.categoriesRequired')}
        </HelperText>
        <HelperText type="error" visible={error !== null}>
          {error ?? ''}
        </HelperText>
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        <Button onPress={() => void save()} disabled={categories.length === 0 || busy || disabled}>
          {t('common.save')}
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}
