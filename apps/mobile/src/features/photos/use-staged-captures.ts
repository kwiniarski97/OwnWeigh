import { useEffect, useMemo, useRef } from 'react';
import type { PhotoFs } from './photo-files';
import { discardStagedPhotos } from './photo-repo';
import type { PickerPhoto } from './PhotoPicker';

/**
 * Tracks a form's captures that are still in staging. Whatever is left when the form unmounts (cancel,
 * back, or captures removed before saving) is deleted.
 */
export function useStagedCaptures(fs: PhotoFs) {
  const staged = useRef(new Set<string>());
  useEffect(() => {
    const pending = staged.current;
    return () => discardStagedPhotos(fs, [...pending]);
  }, [fs]);
  return useMemo(
    () => ({
      /** Call with every new picker value. */
      track(list: PickerPhoto[]) {
        for (const p of list) if (!p.saved) staged.current.add(p.id);
      },
      /** Call after a successful save with the ids moved to own. */
      committed(ids: string[]) {
        for (const id of ids) staged.current.delete(id);
      },
    }),
    [],
  );
}
