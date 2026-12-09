import { createContext, useContext } from 'react';

/**
 * True below a navigator that draws a `ScreenHeader`. `ScreenScrollView` reads it: the header
 * already clears the status bar, so the scroll view drops its own status bar padding and scrim.
 * Kept apart from the header so the scroll view does not pull in expo-router.
 */
export const ScreenHeaderContext = createContext(false);

export function useHasScreenHeader(): boolean {
  return useContext(ScreenHeaderContext);
}
