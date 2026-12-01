import { useCallback, useState, type MouseEvent } from 'react';

export function useShortcutsDialog() {
  const [showKeys, setShowKeys] = useState(false);
  const toggleKeys = useCallback((event?: MouseEvent<HTMLElement>) => {
    // Safari does not focus clicked buttons by default. Give the native dialog a focus return target.
    event?.currentTarget.focus({ preventScroll: true });
    setShowKeys((v) => !v);
  }, []);
  const openFromKeyboard = useCallback(() => setShowKeys(true), []);
  const closeKeys = useCallback(() => setShowKeys(false), []);

  return { showKeys, toggleKeys, openFromKeyboard, closeKeys };
}
