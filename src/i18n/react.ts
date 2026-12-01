import { useSyncExternalStore } from 'react';
import { getLocale, subscribeLocale } from './runtime';

export function useLocale() {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}
