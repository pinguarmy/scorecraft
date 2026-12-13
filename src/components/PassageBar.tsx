import { useId } from 'react';
import { t } from '../i18n/messages';
import { useNumberField } from '../app/useNumberField';
import type { PassageSelection } from '../app/usePassageSelection';

/**
 * The loop's home: select a passage by tapping two measures, type its first and last measure numbers,
 * or end the loop. It stays at the top of the notation while the score scrolls.
 */
export function PassageBar({ passage }: { passage: PassageSelection }) {
  const { step, anchor, loop, loopStart, loopEnd, measureCount } = passage;
  const rangeId = useId();
  const startField = useNumberField({
    value: loopStart,
    min: 1,
    max: Math.max(1, measureCount),
    resetKey: passage.score,
    onCommit: passage.setStart,
  });
  const endField = useNumberField({
    value: loopEnd,
    min: loopStart,
    max: Math.max(1, measureCount),
    resetKey: passage.score,
    onCommit: passage.setEnd,
  });
  const rangeError = startField.error
    ? t('Start measure: {error}', { error: startField.error })
    : endField.error
      ? t('End measure: {error}', { error: endField.error })
      : '';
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
        <>
          <button className="button quiet" onClick={passage.begin}>
            {t('Select passage')}
          </button>
          <button
            className="text-button"
            aria-expanded={passage.editing}
            aria-controls={rangeId}
            onClick={passage.toggleEditing}
          >
            {t('Edit range')}
          </button>
          {loop && (
            <button className="text-button" onClick={passage.endLoop}>
              <span aria-hidden="true">×</span> {t('End loop')}
            </button>
          )}
        </>
      )}
      {passage.editing && !passage.selecting && (
        <div id={rangeId} className="passage-range">
          <div className="loop-range">
            <label>
              {t('Start measure')}
              <input
                type="number"
                aria-label={t('Loop start measure')}
                min="1"
                max={measureCount}
                step="1"
                {...startField.inputProps}
                aria-describedby={rangeError ? 'loop-range-error' : undefined}
              />
            </label>
            <span>{t('to')}</span>
            <label>
              {t('End measure')}
              <input
                type="number"
                aria-label={t('Loop end measure')}
                min={loopStart}
                max={measureCount}
                step="1"
                {...endField.inputProps}
                aria-describedby={rangeError ? 'loop-range-error' : undefined}
              />
            </label>
          </div>
          {rangeError && (
            <p id="loop-range-error" className="field-error" role="alert">
              {rangeError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
