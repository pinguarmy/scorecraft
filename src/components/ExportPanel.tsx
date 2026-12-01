import { t } from '../i18n/catalogs/practice-ui';
import type { Score } from '../music';
import type { ScoreExport } from '../app/useScoreExport';
import { Icon } from './Icon';

type Props = {
  score: Score | null;
  exporter: ScoreExport;
  loopStart: number;
  loopEnd: number;
  allPartsMuted: boolean;
  onHearAllParts: () => void;
};

export function ExportPanel({ score, exporter, loopStart, loopEnd, allPartsMuted, onHearAllParts }: Props) {
  const { exportScope, exporting } = exporter;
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
        <p className="micro-copy export-scope-description">
          {exportScope === 'excerpt' && score
            ? t(
                'Measures {start} to {end} play once, without written repeats. Set the range above; you don’t need to turn on looping.',
                { start: loopStart, end: loopEnd },
              )
            : t('Whole-score exports use the current repeat setting.')}{' '}
          {t('MusicXML always includes the whole score.')}
        </p>
        {allPartsMuted && (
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
            'MusicXML keeps corrections, transposition and repeat markings. MIDI and WAV use the current tempo, parts and sounds, without the count-in or metronome.',
          )}
          {exporting ? ` ${t('Generating file…')}` : ''}
        </p>
      </section>
    </details>
  );
}
