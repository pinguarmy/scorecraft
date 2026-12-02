import { t } from '../i18n/catalogs/practice-ui';
import type { Score } from '../music';
import type { MeasureJump } from '../app/useMeasureJump';
import { useNumberField } from '../app/useNumberField';
import type { PracticeSettings } from '../app/usePracticeSettings';
import '../styles/simple-practice.css';

type Props = {
  score: Score | null;
  practice: PracticeSettings;
  jump: MeasureJump;
  baseTempo: number;
  slowTempo: number;
  fullTempo: number;
  quickLoopLength: number;
  onPracticeCurrentSegment: () => void;
};

export function CurrentPracticePanel({
  score,
  practice,
  jump,
  baseTempo,
  slowTempo,
  fullTempo,
  quickLoopLength,
  onPracticeCurrentSegment,
}: Props) {
  const { loop, loopStart, loopEnd, transpose, metronome, countIn, muted, solo, followRepeats } = practice;
  // Solo overrides saved mutes in playback and exports; the panel says so and leaves the mutes untouched.
  const soloPart = score?.parts.find((part) => part.id === solo) ?? null;
  const measureCount = score?.measures.length || 1;
  const quickMeasureCount = quickLoopLength || 4;
  const slowIsExact = slowTempo === baseTempo * 0.75;
  const fullIsExact = fullTempo === baseTempo;
  const startField = useNumberField({
    value: loopStart,
    min: 1,
    max: measureCount,
    resetKey: score,
    onCommit: (next) => {
      practice.setLoopStart(next);
      practice.setLoopEnd((previous) => Math.max(previous, next));
    },
  });
  const endField = useNumberField({
    value: loopEnd,
    min: loopStart,
    max: measureCount,
    resetKey: score,
    onCommit: practice.setLoopEnd,
  });
  const loopError = startField.error
    ? t('Start measure: {error}', { error: startField.error })
    : endField.error
      ? t('End measure: {error}', { error: endField.error })
      : '';
  // Folded groups still show whatever is switched on, so nothing active is hidden.
  const loopSummary = loop
    ? loopStart === loopEnd
      ? t('Loop: measure {measure}', { measure: loopStart })
      : t('Loop: measures {start}–{end}', { start: loopStart, end: loopEnd })
    : '';
  const optionsSummary = [
    transpose ? t('Transpose {amount}', { amount: `${transpose > 0 ? '+' : ''}${transpose}` }) : '',
    metronome ? t('Metronome') : '',
    countIn ? t('Count-in') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <section
      id="current-practice"
      className="current-practice simple-practice"
      aria-label={t('Current practice')}
      tabIndex={-1}
    >
      <div className="tempo-presets">
        <span
          title={t(
            'If recognition finds no tempo marking, the base tempo is a default and may differ from the original.',
          )}
        >
          {t('Base tempo: {tempo} BPM', { tempo: baseTempo })}
        </span>
        <button
          className="button quiet"
          aria-label={
            slowIsExact ? t('Slow to 75% of base tempo') : t('Set tempo to {tempo} BPM', { tempo: slowTempo })
          }
          title={`${slowTempo} BPM`}
          disabled={!score}
          onClick={() => practice.setTempo(slowTempo)}
        >
          {slowIsExact ? '75%' : `${slowTempo} BPM`}
        </button>
        <button
          className="button quiet"
          aria-label={fullIsExact ? t('Restore base tempo') : t('Set tempo to {tempo} BPM', { tempo: fullTempo })}
          title={`${fullTempo} BPM`}
          disabled={!score}
          onClick={() => practice.setTempo(fullTempo)}
        >
          {fullIsExact ? '100%' : `${fullTempo} BPM`}
        </button>
      </div>
      <button
        className="button quiet full-width quick-loop-button"
        disabled={!score}
        onClick={onPracticeCurrentSegment}
      >
        {quickMeasureCount === 1
          ? t('Practice this measure')
          : t('Practice {count} measures from here', { count: quickMeasureCount })}
      </button>
      <details className="practice-disclosure measure-group">
        <summary>
          {t('Measure controls')}
          {loopSummary && <small>{loopSummary}</small>}
        </summary>
        <div className="practice-group-body">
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
                aria-describedby={startField.error ? 'loop-range-error' : undefined}
                disabled={!score}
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
                aria-describedby={endField.error ? 'loop-range-error' : undefined}
                disabled={!score}
              />
            </label>
          </div>
          {loopError && (
            <p id="loop-range-error" className="field-error" role="alert">
              {loopError}
            </p>
          )}
          <button
            className={`toggle-row ${loop ? 'enabled' : ''}`}
            disabled={!score}
            aria-pressed={loop}
            onClick={() => practice.setLoop((v) => !v)}
          >
            <span>{t('Loop these measures')}</span>
            <span className="switch" />
          </button>
          {score?.playback?.expanded && (
            <>
              <button
                className={`toggle-row ${followRepeats ? 'enabled' : ''}`}
                aria-pressed={followRepeats}
                onClick={() => practice.setFollowRepeats((v) => !v)}
              >
                <span>{t('Follow written repeats')}</span>
                <span className="switch" />
              </button>
              <p className="micro-copy">{t('Turn off the measure loop to follow the repeat setting.')}</p>
            </>
          )}
          <form
            className="measure-jump"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              jump.jumpToMeasure();
            }}
          >
            <label htmlFor="jump-measure">{t('Jump to measure')}</label>
            <input
              id="jump-measure"
              type="number"
              min={1}
              max={score?.measures.length || 1}
              step={1}
              value={jump.jumpMeasure}
              disabled={!score}
              aria-invalid={!!jump.jumpError}
              aria-describedby={jump.jumpError ? 'jump-measure-error' : undefined}
              onFocus={() => {
                jump.jumpFocused.current = true;
              }}
              onBlur={() => {
                jump.jumpFocused.current = false;
              }}
              onChange={(event) => jump.changeJumpMeasure(event.target.value)}
            />
            <button className="button quiet" disabled={!score} type="submit">
              {t('Go')}
            </button>
            {jump.jumpError && (
              <p id="jump-measure-error" role="alert">
                {jump.jumpError}
              </p>
            )}
          </form>
        </div>
      </details>
      <details className="practice-disclosure options-group">
        <summary>
          {t('Playback options')}
          {optionsSummary && <small>{optionsSummary}</small>}
        </summary>
        <div className="practice-group-body">
          <div className="transpose-row">
            <label htmlFor="transpose">{t('Transpose')}</label>
            <div className="stepper">
              <button
                aria-label={t('Lower by one semitone')}
                disabled={!score || transpose <= -12}
                onClick={() => practice.setTranspose((v) => v - 1)}
              >
                −
              </button>
              <output id="transpose">
                {transpose > 0 ? '+' : ''}
                {transpose}
                <small> {t(Math.abs(transpose) === 1 ? 'semitone' : 'semitones')}</small>
              </output>
              <button
                aria-label={t('Raise by one semitone')}
                disabled={!score || transpose >= 12}
                onClick={() => practice.setTranspose((v) => v + 1)}
              >
                {t('+')}
              </button>
            </div>
          </div>
          <div className="practice-clicks">
            <button
              className={`metronome-button ${metronome ? 'selected' : ''}`}
              aria-pressed={metronome}
              disabled={!score}
              onClick={() => practice.setMetronome((v) => !v)}
              title={t('Metronome (M)')}
            >
              <span className="metronome-symbol">♩</span>
              <span>{t('Metronome')}</span>
            </button>
            <button
              className={`toggle-row ${countIn ? 'enabled' : ''}`}
              aria-label={t('One-measure count-in')}
              aria-pressed={countIn}
              disabled={!score}
              onClick={() => practice.setCountIn((value) => !value)}
            >
              <span>{t('Count-in')}</span>
              <span className="switch" />
            </button>
          </div>
        </div>
      </details>
      <section className="parts-section">
        <div className="section-heading">
          <h3>{t('Parts to hear')}</h3>
          {soloPart ? (
            <button className="text-button" onClick={() => practice.setSolo(null)}>
              {t('Leave solo')}
            </button>
          ) : (
            <button className="text-button" disabled={!score || !muted.length} onClick={practice.hearAllParts}>
              {t('All parts')}
            </button>
          )}
        </div>
        {soloPart && (
          <p id="solo-note" className="solo-note">
            {t('Only {name} is audible. Mute buttons are paused; your mutes return when you leave Solo.', {
              name: soloPart.name,
            })}
          </p>
        )}
        <div className="parts-list">
          {score ? (
            score.parts.map((part) => {
              const isMuted = muted.includes(part.id);
              const isSolo = soloPart?.id === part.id;
              const status = !soloPart
                ? ''
                : isSolo
                  ? t(isMuted ? 'Playing alone · your mute is paused' : 'Playing alone')
                  : t('Silent during solo');
              return (
                <div className={`part-row ${soloPart && !isSolo ? 'silenced' : ''}`} key={part.id}>
                  <span className="part-label">
                    <span className="part-name" title={part.name}>
                      {part.name}
                    </span>
                    {status && <small className="part-status">{status}</small>}
                  </span>
                  {/* aria-disabled, not disabled, so keyboard focus stays put when Solo starts. */}
                  <button
                    className={`part-button ${isMuted ? 'selected' : ''}`}
                    aria-label={t(isMuted ? 'Unmute {name}' : 'Mute {name}', { name: part.name })}
                    aria-pressed={isMuted}
                    aria-disabled={soloPart ? true : undefined}
                    aria-describedby={soloPart ? 'solo-note' : undefined}
                    onClick={() => {
                      if (soloPart) return;
                      practice.setMuted((items) =>
                        items.includes(part.id) ? items.filter((id) => id !== part.id) : [...items, part.id],
                      );
                    }}
                  >
                    {isMuted ? t('Muted') : t('Mute')}
                  </button>
                  <button
                    className={`part-button solo ${solo === part.id ? 'selected' : ''}`}
                    aria-label={t('Solo {name}', { name: part.name })}
                    aria-pressed={solo === part.id}
                    onClick={() => practice.setSolo(solo === part.id ? null : part.id)}
                  >
                    {t('Solo')}
                  </button>
                </div>
              );
            })
          ) : (
            <p className="micro-copy">{t('Load a score to choose parts.')}</p>
          )}
        </div>
      </section>
    </section>
  );
}
