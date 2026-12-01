import { t } from '../i18n/catalogs/practice-ui';
import type { CSSProperties, RefObject } from 'react';
import type { Score } from '../music';
import { TEMPO_MIN, TEMPO_MAX } from '../music/tempo';
import { TOOLS_PANEL_ID } from '../app/useMobileTools';
import type { ToolsSection } from '../app/useMobileTools';
import type { PracticePlayer } from '../app/usePracticePlayer';
import { useNumberField } from '../app/useNumberField';
import { Icon } from './Icon';

type Props = {
  /** Disable the transport while the narrow-screen tools dialog is open. */
  inert: boolean;
  score: Score | null;
  playback: PracticePlayer;
  currentMeasureIndex: number;
  tempo: number;
  onTempoChange: (tempo: number) => void;
  practiceSummary: string;
  loop: boolean;
  onEndLoop: () => void;
  allPartsMuted: boolean;
  onHearAllParts: () => void;
  practiceTriggerRef: RefObject<HTMLButtonElement | null>;
  onOpenTools: (section: ToolsSection) => void;
  onSkipMeasure: (direction: number) => void;
};

export function Transport(props: Props) {
  const { score, playback, currentMeasureIndex, tempo } = props;
  const { position, playing, audioState, audioMessage, countInRemaining, countInCancelled } = playback;
  const tempoField = useNumberField({
    value: tempo,
    min: TEMPO_MIN,
    max: TEMPO_MAX,
    onCommit: props.onTempoChange,
    resetKey: score,
  });
  return (
    <section className="transport" aria-label={t('Playback controls')} inert={props.inert ? true : undefined}>
      <div className="section-heading transport-heading">
        <h2>{t('Playback and progress')}</h2>
        <span className="eyebrow">PLAY</span>
      </div>
      <div className="transport-core">
        <div className="timeline">
          <label className="sr-only" htmlFor="score-position">
            {t('Playback position')}
          </label>
          <input
            id="score-position"
            type="range"
            min="0"
            max={score?.totalBeats || 1}
            step="0.05"
            value={Math.min(position, score?.totalBeats || 1)}
            aria-valuetext={
              score
                ? position >= score.totalBeats
                  ? t('End of score')
                  : t('Measure {current} of {total}', {
                      current: currentMeasureIndex + 1,
                      total: score.measures.length,
                    })
                : undefined
            }
            onChange={(e) => playback.seek(Number(e.target.value))}
            disabled={!score}
            style={
              {
                '--progress': `${score ? (position / Math.max(1, score.totalBeats)) * 100 : 0}%`,
              } as CSSProperties
            }
          />
          <div className="timeline-labels">
            <span>
              {score
                ? t('Measure {current} / {total}', {
                    current: String(currentMeasureIndex + 1).padStart(2, '0'),
                    total: String(score.measures.length).padStart(2, '0'),
                  })
                : t('No score loaded')}
            </span>
            <span>
              {countInRemaining !== null
                ? t('Count-in · Start at measure {measure}', { measure: currentMeasureIndex + 1 })
                : playing
                  ? t('Playing')
                  : t('Press Space to start')}
              <kbd>space</kbd>
            </span>
          </div>
        </div>
        <div className="transport-row">
          <div className="playback-buttons">
            <button
              className="icon-button"
              onClick={playback.stopAndRewind}
              disabled={!score}
              aria-label={t('Stop and return to the beginning')}
              title={t('Stop and return to the beginning')}
            >
              <Icon name="stop" size={17} />
            </button>
            <button
              className="icon-button"
              onClick={() => props.onSkipMeasure(-1)}
              disabled={!score}
              aria-label={t('Previous measure')}
              title={t('Previous measure ←')}
            >
              <Icon name="back" />
            </button>
            <button
              className="play-button"
              onClick={() => void playback.togglePlay()}
              disabled={!score}
              aria-label={audioState === 'loading' ? t('Cancel sound loading') : playing ? t('Pause') : t('Play')}
              aria-keyshortcuts={score && !props.inert ? 'Space' : undefined}
              title={t('Space: play or pause')}
            >
              <Icon name={playing ? 'pause' : 'play'} size={23} />
            </button>
            <button
              className="icon-button"
              onClick={() => props.onSkipMeasure(1)}
              disabled={!score}
              aria-label={t('Next measure')}
              title={t('Next measure →')}
            >
              <Icon name="forward" />
            </button>
          </div>
          <div className="tempo-control">
            <label htmlFor="tempo">{t('Tempo')}</label>
            <div>
              <input
                id="tempo"
                type="number"
                min={TEMPO_MIN}
                max={TEMPO_MAX}
                step="1"
                {...tempoField.inputProps}
                aria-describedby={tempoField.error ? 'tempo-error' : undefined}
                disabled={!score}
              />
              <span>BPM</span>
            </div>
            <input
              aria-label={t('Adjust tempo')}
              type="range"
              min={TEMPO_MIN}
              max={TEMPO_MAX}
              value={tempo}
              onChange={(e) => props.onTempoChange(Number(e.target.value))}
              disabled={!score}
            />
          </div>
        </div>
        {tempoField.error && (
          <p id="tempo-error" className="field-error" role="alert">
            {t('Tempo: {error}', { error: tempoField.error })}
          </p>
        )}
      </div>
      <div className="dock-action-row">
        <div
          className="practice-state"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-label={t('Practice status')}
        >
          <span>{score ? props.practiceSummary : t('Load a score to start practicing')}</span>
          {props.loop && (
            <button className="text-button" onClick={props.onEndLoop}>
              {t('End loop')}
            </button>
          )}
          {props.allPartsMuted && (
            <div className="practice-silent-warning">
              <span>{t('All parts are muted. You won’t hear any notes during playback.')}</span>
              <button className="text-button" onClick={props.onHearAllParts}>
                {t('Unmute all parts')}
              </button>
            </div>
          )}
        </div>
        {/* Both buttons open the same tools panel at different sections. */}
        <div className="mobile-tools-actions">
          <button
            ref={props.practiceTriggerRef}
            className="mobile-tools-trigger"
            aria-haspopup="dialog"
            aria-controls={TOOLS_PANEL_ID}
            onClick={() => props.onOpenTools('practice')}
          >
            {t('Current practice')}
          </button>
          <button
            className="mobile-tools-trigger"
            aria-haspopup="dialog"
            aria-controls={TOOLS_PANEL_ID}
            onClick={() => props.onOpenTools('tools')}
          >
            {t('Tools')}
          </button>
        </div>
      </div>
      <div
        className={`count-in-status ${countInRemaining !== null ? 'is-counting' : ''}`}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {countInRemaining !== null
          ? t(
              countInRemaining === 1
                ? 'Count-in: {count} beat left. Start at measure {measure}.'
                : 'Count-in: {count} beats left. Start at measure {measure}.',
              { count: countInRemaining, measure: currentMeasureIndex + 1 },
            )
          : countInCancelled
            ? t('Count-in canceled. Press play to start again.')
            : ''}
      </div>
      {audioState === 'loading' && (
        <div className="audio-status" role="status">
          {t('Loading local sounds…')}{' '}
          <button className="text-button" onClick={() => playback.player.current?.pause()}>
            {t('Cancel loading')}
          </button>
        </div>
      )}
      {audioState === 'error' && (
        <div className="audio-status error" role="alert">
          {audioMessage ||
            t('The selected sound couldn’t load. Press play to retry. No other sound will be substituted.')}
        </div>
      )}
    </section>
  );
}
