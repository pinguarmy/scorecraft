import { t } from '../i18n/catalogs/shell';
import { setLocale, type Locale } from '../i18n/runtime';

type Props = {
  inert: boolean;
  locale: Locale;
  onToggleShortcuts: () => void;
};

export function Masthead({ inert, locale, onToggleShortcuts }: Props) {
  return (
    <header className="masthead" inert={inert ? true : undefined}>
      <a
        className="brand"
        href="#"
        onClick={(e) => e.preventDefault()}
        aria-label={locale === 'zh-CN' ? '谱间 ScoreCraft' : 'ScoreCraft'}
      >
        <span className="brand-seal" aria-hidden="true">
          {locale === 'zh-CN' ? '谱' : 'S'}
        </span>
        <span className="brand-name">
          {locale === 'zh-CN' ? (
            <>
              谱间<span>ScoreCraft</span>
            </>
          ) : (
            'ScoreCraft'
          )}
        </span>
      </a>
      <div className="masthead-note">{t('Make time for a page of music.')}</div>
      <div className="masthead-actions">
        <span className="local-badge">
          <i />
          {t('Local workspace')}
        </span>
        <label className="language-setting">
          <span>{t('Language')}</span>
          <select
            value={locale}
            onChange={(event) => setLocale(event.currentTarget.value === 'zh-CN' ? 'zh-CN' : 'en')}
          >
            <option value="en" lang="en">
              English
            </option>
            <option value="zh-CN" lang="zh-CN">
              简体中文
            </option>
          </select>
        </label>
        <button
          className="icon-button"
          aria-label={t('Keyboard shortcuts')}
          title={t('Keyboard shortcuts')}
          onClick={onToggleShortcuts}
        >
          ?
        </button>
      </div>
    </header>
  );
}
