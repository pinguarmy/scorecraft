import { t } from '../i18n/catalogs/practice-ui';
import { t as desktopText } from '../i18n/catalogs/desktop-downloads';
import { isDesktopApp } from '../app/engine-guidance';
import type { Score } from '../music';
import { DEFAULT_INSTRUMENT, INSTRUMENTS } from '../music/instruments';
import type { InstrumentId } from '../music/instruments';
import { ARRANGEMENTS } from '../music/arrangements';
import type { InstrumentArrangement } from '../app/useInstrumentArrangement';

/** Describe what each preset does; use its shared label when it needs no explanation. */
const arrangementLabel = (item: (typeof ARRANGEMENTS)[number]) =>
  item.id === 'piano-bright'
    ? t('Bright piano for all parts')
    : item.id === 'piano-warm'
      ? t('Warm piano for all parts')
      : item.id === 'acoustic'
        ? t('Guitar and bass')
        : item.label;

type Props = {
  score: Score | null;
  partInstruments: Record<string, InstrumentId>;
  instruments: InstrumentArrangement;
  audioReady: boolean;
  onToggleShortcuts: () => void;
};

export function SoundSettings({ score, partInstruments, instruments, audioReady, onToggleShortcuts }: Props) {
  const { showInstrumentDetails, instrumentWarnings } = instruments;
  return (
    <details id="sound-settings" className="practice-disclosure sound-settings">
      <summary>
        {t('Sound')}
        <small>{t('Arrangements and instruments')}</small>
      </summary>
      <section className="inspector-section">
        <div className="arrangement-controls">
          <label htmlFor="arrangement-preset">{t('Arrangement for the whole score')}</label>
          <select
            id="arrangement-preset"
            value={instruments.arrangementPreset}
            disabled={!score}
            onChange={(e) => instruments.applyArrangement(e.target.value)}
          >
            <option value="none">{t('Current arrangement')}</option>
            {ARRANGEMENTS.map((item) => (
              <option key={item.id} value={item.id}>
                {arrangementLabel(item)}
              </option>
            ))}
          </select>
          <label htmlFor="all-parts-instrument">{t('Instrument for all parts')}</label>
          <select
            id="all-parts-instrument"
            value=""
            disabled={!score}
            onChange={(e) => instruments.applyAllInstruments(e.target.value)}
          >
            <option value="" disabled>
              {t('Choose an instrument for all parts')}
            </option>
            {INSTRUMENTS.map((instrument) => (
              <option
                key={instrument.id}
                value={instrument.id}
                disabled={
                  instrument.id === 'drums' &&
                  (!score ||
                    score.parts.some(
                      (part) => !part.notes.length || !part.notes.every((note) => note.percussion !== undefined),
                    ))
                }
              >
                {instrument.label}
              </option>
            ))}
          </select>
          <p className="micro-copy">
            {t(
              'Choosing a preset changes the whole score. Presets are for practice; they don’t identify the original instruments. Percussion parts keep the drum kit.',
            )}
          </p>
          <button
            className="text-button instrument-details-toggle"
            aria-expanded={showInstrumentDetails}
            aria-controls="individual-instrument-controls"
            onClick={() => instruments.setShowInstrumentDetails((value) => !value)}
          >
            {t('Set instruments by part')} {showInstrumentDetails ? '−' : t('+')}
          </button>
        </div>
        <div id="individual-instrument-controls" hidden={!showInstrumentDetails}>
          {score?.parts.map((part) => (
            <label className="part-instrument-field" key={part.id}>
              <span>{part.name}</span>
              <select
                aria-label={t('Instrument for {name}', { name: part.name })}
                value={partInstruments[part.id] || DEFAULT_INSTRUMENT}
                onChange={(event) => instruments.changePartInstrument(part.id, event.target.value)}
              >
                {INSTRUMENTS.map((instrument) => (
                  <option
                    key={instrument.id}
                    value={instrument.id}
                    disabled={instrument.id === 'drums' && !part.notes.some((note) => note.percussion !== undefined)}
                  >
                    {instrument.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {instrumentWarnings.length > 0 && (
          <div className="instrument-warnings" role="status">
            {instrumentWarnings.map((warning, index) => (
              <p key={index}>{warning}</p>
            ))}
          </div>
        )}
        <p className="micro-copy">
          {t(
            'Piano, guitar, bass and violin use local recordings. The synth pad and electronic drums use synthesized sounds.',
          )}
        </p>
        <div className="transport-note">
          <span className={`status-dot ${audioReady ? 'ready' : ''}`} />
          {isDesktopApp() ? (
            <a href="/audio/piano/README.md" download="piano-recording-credits.md">
              {desktopText('Download piano recording credits')}
            </a>
          ) : (
            <a href="/audio/piano/README.md" target="_blank" rel="noreferrer">
              {t('Piano samples: Salamander / Yamaha C5')}
            </a>
          )}
          <span className="keyboard-link">
            <button className="text-button" onClick={onToggleShortcuts}>
              {t('Keyboard shortcuts ↗')}
            </button>
          </span>
        </div>
      </section>
    </details>
  );
}
