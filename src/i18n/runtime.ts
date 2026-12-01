export type Locale = 'en' | 'zh-CN';
export type MessageParams = Record<string, string | number>;

const preferenceKey = 'scorecraft.locale';
const listeners = new Set<() => void>();

/** Match only the Chinese scripts and regions this edition supports. */
export function resolveLocale(tag?: string | null): Locale {
  if (!tag) return 'en';
  try {
    const { language, script, region } = new Intl.Locale(tag);
    if (language === 'zh' && (script === 'Hans' || (!script && (!region || region === 'CN' || region === 'SG')))) {
      return 'zh-CN';
    }
  } catch {
    // An invalid language tag uses the English edition.
  }
  return 'en';
}

function initialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(preferenceKey);
    if (saved !== null) return resolveLocale(saved);
  } catch {
    // Language switching still works when the browser blocks storage.
  }
  return resolveLocale(window.navigator.language);
}

let locale = initialLocale();

export function getLocale(): Locale {
  return locale;
}

export function setLocale(next: Locale): void {
  const resolved = resolveLocale(next);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(preferenceKey, resolved);
    } catch {
      // Keep the selection for the current window.
    }
  }
  if (locale === resolved) return;
  locale = resolved;
  for (const notify of listeners) notify();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function createTranslator(catalog: Record<string, string>) {
  return (englishKey: string, params?: MessageParams, language: Locale = getLocale()): string => {
    const text = language === 'zh-CN' && Object.hasOwn(catalog, englishKey) ? catalog[englishKey] : englishKey;
    return params
      ? text.replace(/\{(\w+)\}/g, (token, name: string) =>
          Object.hasOwn(params, name) ? String(params[name]) : token,
        )
      : text;
  };
}
