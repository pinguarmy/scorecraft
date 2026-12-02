import { t } from '../i18n/catalogs/practice-ui';
import type { PassageSelection } from '../app/usePassageSelection';
import '../styles/simple-practice.css';

/**
 * The visible way into passage selection. It stays at the top of the notation while the score scrolls.
 * Ending a loop stays in the transport, and the numeric fields in Current practice remain the keyboard route.
 */
export function PassageBar({ passage }: { passage: PassageSelection }) {
  const { step, anchor, loop, loopStart, loopEnd } = passage;
  return (
    <div className={`passage-bar ${passage.selecting ? 'is-selecting' : ''}`} role="group" aria-label={t('Passage')}>
      <p className="passage-status" role="status" aria-live="polite">
        {step === 'start'
          ? t('Tap the first measure of your passage.')
          : step === 'end'
            ? t('Starts at measure {measure}. Tap the last measure, or the same one again for a single measure.', {
                measure: anchor ?? 1,
              })
            : loop
              ? loopStart === loopEnd
                ? t('Loop: measure {measure}', { measure: loopStart })
                : t('Loop: measures {start}–{end}', { start: loopStart, end: loopEnd })
              : ''}
      </p>
      {passage.selecting ? (
        <button className="button quiet" onClick={passage.cancel}>
          {t('Cancel selection')}
        </button>
      ) : (
        <button className="button quiet" onClick={passage.begin}>
          {t('Select passage')}
        </button>
      )}
    </div>
  );
}
