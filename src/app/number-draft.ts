import { t } from '../i18n/catalogs/app';

export type NumberRange = { min: number; max: number };

/** Accept whole numbers within range immediately; leave other drafts alone while typing. */
export function liveNumber(draft: string, { min, max }: NumberRange): number | null {
  const text = draft.trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

/** On blur or Enter, keep valid values, round and clamp numbers, or restore the previous value. */
export function settleNumber(draft: string, range: NumberRange, current: number): { value: number; message: string } {
  const live = liveNumber(draft, range);
  if (live !== null) return { value: live, message: '' };
  const text = draft.trim();
  const number = text ? Number(text) : NaN;
  if (!Number.isFinite(number))
    return {
      value: current,
      get message() {
        return t('Enter a whole number from {min} to {max}. Restored to {value}.', { ...range, value: current });
      },
    };
  const value = Math.max(range.min, Math.min(range.max, Math.round(number)));
  return {
    value,
    get message() {
      return t('Enter a whole number from {min} to {max}. Changed to {value}.', { ...range, value });
    },
  };
}
