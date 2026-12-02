import { t } from '../i18n/catalogs/practice-ui';
import type { Score } from '../music';
import type { ScoreExport } from '../app/useScoreExport';
import { Icon } from './Icon';

type Props = {
  score: Score | null;
  exporter: ScoreExport;
  onHearAllParts: () => void;
};

export function ExportPanel({ score, exporter, onHearAllParts }: Props) {
  const { exportScope, exporting, handoff, result } = exporter;
  return (
    <details id="export-settings" className="practice-disclosure export-settings">
      <summary>{t('Export score and audio')}</summary>
      <section className="inspector-section export-section">
        <div className="section-heading">
          <h2>{t('Download your practice files')}</h2>
          <Icon name="download" size={17} />
        </div>
        <label className="field-label" htmlFor="export-scope">
          {t('Audio and MIDI export range')}
        </label>
        <select
          id="export-scope"
          className="export-scope-select"
          value={exportScope}
          disabled={!score || exporting}
          onChange={(e) => exporter.setExportScope(e.target.value === 'excerpt' ? 'excerpt' : 'full')}
        >
          <option value="full">{t('Whole score')}</option>
          <option value="excerpt">{t('Selected measures')}</option>
        </select>
        {handoff && (
          <p className="export-preview">
            <strong>{t('MIDI and WAV preview')}</strong>
            <br />
            {handoff.preview}
          </p>
        )}
        <p className="micro-copy export-scope-description">
          {exportScope === 'excerpt'
            ? t('Selected measures play once without written repeats. Use the practice range; looping is optional.')
            : t('Whole-score exports use the current repeat setting.')}{' '}
          {t('MusicXML always includes the whole score.')}
        </p>
        {handoff?.allPartsMuted && (
          <div className="practice-silent-warning">
            <span role="status">
              {t('MIDI and WAV will contain no notes. MusicXML still includes the whole score.')}
            </span>
            <button className="text-button" type="button" onClick={onHearAllParts}>
              {t('Unmute all parts')}
            </button>
          </div>
        )}
        <div className="export-buttons">
          <button disabled={!score || exporting} onClick={() => void exporter.exportScore('xml')}>
            MusicXML<span>{t('Full score')}</span>
          </button>
          <button disabled={!score || exporting} onClick={() => void exporter.exportScore('midi')}>
            MIDI<span>{t('Notes')}</span>
          </button>
          <button disabled={!score || exporting} onClick={() => void exporter.exportScore('wav')}>
            WAV<span>{t('Audio')}</span>
          </button>
        </div>
        <p className="micro-copy">
          {t(
            'MusicXML keeps corrections, transposition and repeat markings. MIDI and WAV use the selected sounds without the count-in or metronome.',
          )}
        </p>
        {result && (
          <p
            className={result.status === 'error' ? 'field-error' : 'micro-copy'}
            role={result.status === 'error' ? 'alert' : 'status'}
          >
            {result.status === 'error'
              ? t('Could not export {name}: {error}', { name: result.name, error: result.error ?? '' })
              : t(result.status === 'pending' ? 'Preparing {name}…' : 'Download started: {name}', {
                  name: result.name,
                })}
          </p>
        )}
      </section>
    </details>
  );
}
