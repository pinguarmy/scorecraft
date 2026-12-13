import { useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { liveNumber, settleNumber } from './number-draft';

// Inserting a hint can move the button under the pointer. Wait until the click completes.
let pointerDown = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (pointerDown = true), true);
  window.addEventListener('pointerup', () => (pointerDown = false), true);
  window.addEventListener('pointercancel', () => (pointerDown = false), true);
}

function showWhenPointerReleased(show: () => void) {
  if (!pointerDown) {
    show();
    return;
  }
  const later = () => {
    window.removeEventListener('pointerup', later, true);
    window.removeEventListener('pointercancel', later, true);
    window.setTimeout(show, 0);
  };
  window.addEventListener('pointerup', later, true);
  window.addEventListener('pointercancel', later, true);
}

type Options = {
  /** The value currently in use. */
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  /** Change this when loading a different score to discard any unfinished draft. */
  resetKey?: unknown;
};

/**
 * Commit valid input as the user types. On blur, settle and commit only drafts the user edited; Enter always commits;
 * otherwise follow external changes such as tempo presets or slider values. Sync during render
 * so a later effect cannot overwrite freshly typed input with an older value.
 */
export function useNumberField({ value, min, max, onCommit, resetKey }: Options) {
  const [draft, setDraft] = useState(String(value));
  const [resultWithHint, setResultWithHint] = useState<ReturnType<typeof settleNumber> | null>(null);
  const error = resultWithHint?.message ?? '';
  const [edited, setEdited] = useState(false);
  const [syncedKey, setSyncedKey] = useState(resetKey);
  const [syncedValue, setSyncedValue] = useState(value);

  if (syncedKey !== resetKey) {
    setSyncedKey(resetKey);
    setSyncedValue(value);
    setDraft(String(value));
    setResultWithHint(null);
    setEdited(false);
  } else if (syncedValue !== value) {
    setSyncedValue(value);
    if (!edited) setDraft(String(value));
  }

  function change(next: string) {
    setEdited(true);
    setDraft(next);
    setResultWithHint(null);
    const live = liveNumber(next, { min, max });
    if (live !== null && live !== value) onCommit(live);
  }

  /** Enter always commits, so pressing it on the number already shown still loops that measure. */
  function settle(force = false) {
    if (!edited && !force) {
      setDraft(String(value));
      return;
    }
    setEdited(false);
    const result = settleNumber(draft, { min, max }, value);
    setDraft(String(result.value));
    if (result.message) showWhenPointerReleased(() => setResultWithHint(result));
    else setResultWithHint(null);
    onCommit(result.value);
  }

  return {
    draft,
    error,
    inputProps: {
      value: draft,
      'aria-invalid': error ? true : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement>) => change(event.target.value),
      onBlur: () => settle(),
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          settle(true);
        }
      },
    },
  };
}
