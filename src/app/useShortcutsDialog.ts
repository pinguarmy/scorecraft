import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

type Options = {
  sheetOpen: boolean;
  setMobileToolsOpen: (open: boolean) => void;
  practiceTriggerRef: RefObject<HTMLButtonElement | null>;
};

/**
 * Keep Tab inside the shortcuts dialog; Escape closes it and returns focus. If the mobile
 * tools panel launched it, close that panel and return focus to the practice trigger.
 */
export function useShortcutsDialog({ sheetOpen, setMobileToolsOpen, practiceTriggerRef }: Options) {
  const [showKeys, setShowKeys] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const shortcutTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!showKeys) return;
    const before = shortcutTrigger.current;
    function trap(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowKeys(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const buttons = dialogRef.current?.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]');
      if (!buttons?.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      before?.focus();
    };
  }, [showKeys]);

  /** Toggle the dialog from its button or link. */
  function toggleKeys() {
    if (!showKeys) {
      shortcutTrigger.current = sheetOpen ? practiceTriggerRef.current : (document.activeElement as HTMLElement | null);
      setMobileToolsOpen(false);
    }
    setShowKeys((v) => !v);
  }

  /** Open the dialog with the question-mark shortcut. */
  const openFromKeyboard = useCallback(() => {
    shortcutTrigger.current = document.activeElement as HTMLElement | null;
    setShowKeys(true);
  }, []);

  const closeKeys = useCallback(() => setShowKeys(false), []);

  return { showKeys, dialogRef, toggleKeys, openFromKeyboard, closeKeys };
}
