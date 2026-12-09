import { useSyncExternalStore } from 'react';

/** One transient message, shown by `ToastHost` at the app root so it outlives the screen that raised it. */
export type Toast = { id: number; message: string };

let current: Toast | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Shows `message`; it replaces any toast still on screen. */
export function showToast(message: string) {
  current = { id: Date.now(), message };
  emit();
}

export function dismissToast() {
  current = null;
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
const getSnapshot = () => current;

export function useToast(): Toast | null {
  return useSyncExternalStore(subscribe, getSnapshot);
}
