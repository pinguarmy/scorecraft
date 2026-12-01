import { useCallback, useEffect, useState } from 'react';
import { fetchHealth } from '../api/scorecraft';
import type { Health } from '../api/scorecraft';
import { getLocale } from '../i18n/runtime';
import { useLocale } from '../i18n/react';

/** Refresh on mount, on language changes, or when the user requests another check. */
export function useHealth() {
  const locale = useLocale();
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState(false);

  const refreshHealth = useCallback(async () => {
    const requestedLocale = getLocale();
    try {
      const data = await fetchHealth();
      if (requestedLocale !== getLocale()) return;
      setHealth(data);
      setHealthError(false);
    } catch {
      if (requestedLocale !== getLocale()) return;
      setHealth(null);
      setHealthError(true);
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth, locale]);

  return { health, healthError, refreshHealth };
}
