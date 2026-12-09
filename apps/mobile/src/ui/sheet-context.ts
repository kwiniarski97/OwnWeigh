import { createContext, useContext, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { isFormDirty } from './sheet-rules';

/** Height of the drag strip at the top of a `BottomSheet` (handle and close button), in dp. */
export const SHEET_HANDLE_HEIGHT = 48;

/** What a form inside a `BottomSheet` tells the sheet. Kept apart from the sheet so rntests need no gestures. */
export type SheetApi = {
  /** The form has changes that closing would lose: swipe and scrim then ask first. */
  setDirty: (dirty: boolean) => void;
  /** The next close is a finished save or delete: no question, nothing to lose. */
  allowClose: () => void;
};

export const SheetContext = createContext<SheetApi | null>(null);

/** Reports whether `values` (plain data) differ from the ones the form opened with. */
export function useSheetDirty(values: unknown): void {
  const sheet = useContext(SheetContext);
  const [initial] = useState(() => JSON.stringify(values));
  const dirty = isFormDirty(JSON.parse(initial), values);
  useEffect(() => {
    sheet?.setDirty(dirty);
  }, [sheet, dirty]);
  // A form that unmounts (the shot form remounts per medication) takes its changes with it.
  useEffect(() => () => sheet?.setDirty(false), [sheet]);
}

/** Closes the sheet after a save or delete, without the discard question. */
export function useCloseSheet(): () => void {
  const sheet = useContext(SheetContext);
  const router = useRouter();
  return () => {
    sheet?.allowClose();
    router.back();
  };
}
