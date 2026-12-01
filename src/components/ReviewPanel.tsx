import { t } from '../i18n/catalogs/practice-ui';
import type { RefObject } from 'react';
import type { Score } from '../music';
import { noteLabel, pitchName } from '../app/score-helpers';
import type { Original } from '../app/types';
import type { ScoreCorrections } from '../app/useScoreCorrections';
import { Icon } from './Icon';

const beatTypes = [1, 2, 4, 8, 16, 32, 64];

type Props = {
  reviewRef: RefObject<HTMLDetailsElement | null>;
  score: Score | null;
  original: Original | null;
  onShowOriginal: () => void;
  reviewWarnings: string[];
  currentMeasureIndex: number;
  corrections: ScoreCorrections;
};

export function ReviewPanel({
  reviewRef,
  score,
  original,
  onShowOriginal,
  reviewWarnings,
  currentMeasureIndex,
  corrections,
}: Props) {
  return (
    <details ref={reviewRef} id="review-settings" className="practice-disclosure review-settings">
      <summary>
        {t('Review score')}
        <small>{original ? t('Original · Notes · Meter') : t('Notes · Meter · Names')}</small>
      </summary>
      <div className="review-intro">
        <p>
          {t(
            'Check pitches, time signatures and names against the original. Even a score that sounds right can contain recognition errors.',
          )}
        </p>
        {original && (
          <button className="button quiet full-width" onClick={onShowOriginal}>
            {t('Compare with original')}
          </button>
        )}
      </div>
      {score && reviewWarnings.length > 0 && (
        <section className="score-warnings">
          <h3>{t('Review and playback notes ({count})', { count: reviewWarnings.length })}</h3>
          <ul>
            {reviewWarnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </section>
      )}
      <section className="inspector-section">
        <OctaveShiftCheck score={score} octaves={corrections.octaves} />
        <MeterCorrectionForm score={score} meter={corrections.meter} />
      </section>
      <PartNameEditor score={score} partNames={corrections.partNames} />
      <NoteCorrection
        score={score}
        currentMeasureIndex={currentMeasureIndex}
        notes={corrections.notes}
        history={corrections.history}
      />
      <details className="practice-disclosure capability-settings">
        <summary>{t('What playback supports')}</summary>
        <section className="inspector-section">
          <p className="inspector-copy">
            {t(
              'Practice individual parts or play them together to hear their pitches and rhythms. Each part can have its own instrument. The default is bright piano. Vocal parts play as instruments, not sung voices.',
            )}
          </p>
          <p className="micro-copy">
            {t(
              'Playback may omit ornaments, articulations, gradual changes in volume or pedal markings. Check the playback notes for this score. Smooth playback does not rule out recognition errors.',
            )}
          </p>
        </section>
      </details>
    </details>
  );
}

function OctaveShiftCheck({ score, octaves }: { score: Score | null; octaves: ScoreCorrections['octaves'] }) {
  if (!(octaves.openCount > 0))
    return <p className="micro-copy">{t('Every octave line has an end. Other markings still need checking.')}</p>;
  return (
    <>
      <p className="micro-copy">
        {t(
          'Octave lines missing an end: {count}. They may look right on the page even if recognition missed a marking.',
          { count: octaves.openCount },
        )}
      </p>
      <button className="button quiet full-width" disabled={!score} onClick={() => octaves.setConfirming(true)}>
        {t('Remove unclosed octave lines')}
      </button>
      {octaves.confirming && (
        <div className="scan-delete-confirm" role="group" aria-label={t('Confirm removal of unclosed octave lines')}>
          <p>
            {t(
              'Remove these lines only if they are absent from the original. This changes the corrected copy in your browser, not the pitches or the original scan. You can undo it.',
            )}
          </p>
          <button className="text-button" onClick={() => void octaves.remove()}>
            {t('Confirm removal')}
          </button>
          <button className="text-button" onClick={() => octaves.setConfirming(false)}>
            {t('Cancel')}
          </button>
        </div>
      )}
    </>
  );
}

function MeterCorrectionForm({ score, meter }: { score: Score | null; meter: ScoreCorrections['meter'] }) {
  return (
    <form
      className="meter-correction-form"
      onSubmit={(e) => {
        e.preventDefault();
        meter.request();
      }}
    >
      <h3>{t('Time signature correction')}</h3>
      <p className="micro-copy">
        {t(
          'Enter the time signature from the original. It takes effect at the selected measure. Later time signature changes stay in place.',
        )}
      </p>
      <div className="meter-fields">
        <label>
          {t('Starting measure')}
          <input
            type="number"
            aria-label={t('Time signature starting measure')}
            min={1}
            max={score?.measures.length || 1}
            step={1}
            value={meter.measure}
            disabled={!score}
            onChange={(e) => meter.change('measure', Number(e.target.value))}
          />
        </label>
        <label>
          {t('Numerator')}
          <input
            type="number"
            aria-label={t('Time signature numerator')}
            min={1}
            max={32}
            step={1}
            value={meter.beats}
            disabled={!score}
            onChange={(e) => meter.change('beats', Number(e.target.value))}
          />
        </label>
        <label>
          {t('Denominator')}
          <select
            aria-label={t('Time signature denominator')}
            value={meter.beatType}
            disabled={!score}
            onChange={(e) => meter.change('beatType', Number(e.target.value))}
          >
            {beatTypes.map((value) => (
              <option value={value} key={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="submit" className="button quiet full-width" disabled={!score}>
        {t('Correct time signature')}
      </button>
      {meter.confirming && (
        <div className="scan-delete-confirm" role="group" aria-label={t('Confirm time signature correction')}>
          <p>
            {t(
              'Apply {beats}/{beatType} to all source parts from measure {measure}? This changes the time signature and measure boundaries, but not note durations or later time signature changes. You can undo it.',
              { beats: meter.beats, beatType: meter.beatType, measure: meter.measure },
            )}
          </p>
          <button type="button" className="text-button" onClick={() => void meter.apply()}>
            {t('Apply time signature')}
          </button>
          <button type="button" className="text-button" onClick={() => meter.setConfirming(false)}>
            {t('Cancel')}
          </button>
        </div>
      )}
    </form>
  );
}

function PartNameEditor({ score, partNames }: { score: Score | null; partNames: ScoreCorrections['partNames'] }) {
  return (
    <section className="inspector-section part-names">
      <h3>{t('Part names')}</h3>
      {score?.parts
        .filter((part) => part.sourcePartId)
        .map((part) => (
          <div className="part-name-editor" key={part.id}>
            <div>
              <span>{part.name}</span>
              <button
                className="text-button"
                aria-label={t('Rename {name}', { name: part.name })}
                onClick={() => partNames.begin(part.id)}
              >
                {t('Rename')}
              </button>
            </div>
            {partNames.renamingPartId === part.id && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void partNames.save();
                }}
              >
                <label>
                  {t('Part name')}
                  <input
                    value={partNames.draft}
                    maxLength={120}
                    onChange={(event) => partNames.setDraft(event.target.value)}
                  />
                </label>
                <button className="button quiet" type="submit">
                  {t('Save part name')}
                </button>
                <button className="text-button" type="button" onClick={() => partNames.setRenamingPartId(null)}>
                  {t('Cancel')}
                </button>
              </form>
            )}
          </div>
        ))}
    </section>
  );
}

type NoteCorrectionProps = {
  score: Score | null;
  currentMeasureIndex: number;
  notes: ScoreCorrections['notes'];
  history: ScoreCorrections['history'];
};

function NoteCorrection({ score, currentMeasureIndex, notes, history }: NoteCorrectionProps) {
  const { selectedNote, visibleNotes, editPitch } = notes;
  return (
    <section className="review-note-section">
      <h3>{t('Note correction')}</h3>
      <section className="inspector-section correction-section">
        <label className="field-label" htmlFor="note-select">
          {t('Notes in measure {measure}', { measure: currentMeasureIndex + 1 })}
        </label>
        <select
          id="note-select"
          value={notes.selectedNoteId || ''}
          disabled={!score}
          onChange={(e) => notes.selectNote(e.target.value)}
        >
          <option value="">{t('Select a note')}</option>
          {selectedNote && !visibleNotes.some((n) => n.id === selectedNote.id) && (
            <option value={selectedNote.id}>
              {t('Measure {measure} · {note}', { measure: selectedNote.measure, note: noteLabel(score, selectedNote) })}
            </option>
          )}
          {visibleNotes.map((note) => (
            <option value={note.id} key={note.id}>
              {noteLabel(score, note)}
            </option>
          ))}
        </select>
        {selectedNote ? (
          <div className="note-editor">
            <div className="note-original">
              <span>{t('Original pitch')}</span>
              <strong>{pitchName(selectedNote.midi)}</strong>
              <small>
                {t(
                  selectedNote.duration === 1
                    ? 'Duration: {duration} beat · MIDI {midi}'
                    : 'Duration: {duration} beats · MIDI {midi}',
                  { duration: selectedNote.duration, midi: selectedNote.midi },
                )}
              </small>
            </div>
            <label className="field-label" htmlFor="correct-pitch">
              {t('Change to')} <span>{pitchName(editPitch)}</span>
            </label>
            <select id="correct-pitch" value={editPitch} onChange={(e) => notes.setEditPitch(Number(e.target.value))}>
              {Array.from({ length: 128 }, (_, midi) => (
                <option key={midi} value={midi}>
                  {pitchName(midi)} · MIDI {midi}
                </option>
              ))}
            </select>
            <button
              className="button ink full-width"
              onClick={() => void notes.correct()}
              disabled={selectedNote.midi === editPitch}
            >
              {t('Apply pitch correction')}
            </button>
          </div>
        ) : (
          <div className="note-placeholder">
            <Icon name="pen" size={24} />
            <span>
              {t('Choose a note from the list above.')}
              <br />
              {t('Click the score to help locate it.')}
            </span>
          </div>
        )}
        <button
          className="text-button undo-button"
          disabled={!history.undo.length}
          onClick={() => void history.undoCorrection()}
        >
          <Icon name="undo" size={14} />
          {t('Undo correction')}
          {history.undo.length ? ` · ${history.undo.length}` : ''}
        </button>
        <p className="micro-copy">
          {t(
            'Edit pitches in the original key. You can undo the last 12 changes. Rhythm, ties, slurs and layout can’t be edited here.',
          )}
        </p>
      </section>
    </section>
  );
}
