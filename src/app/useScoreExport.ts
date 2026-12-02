import { t } from '../i18n/catalogs/app';
import { useState } from 'react';
import { exportMidi, scoreToWav, transposeXml } from '../music';
import type { Score } from '../music';
import type { InstrumentId } from '../music/instruments';
import { musicXmlBackup, MUSICXML_MIME } from '../practice/library-size';
import { describePracticeExport } from './practice-export';
import { effectiveMutedParts, exportFileBase } from './score-helpers';
import type { SetNotice } from './types';

/** Trigger a browser download with a temporary link. */
export function download(data: string | Uint8Array, mime: string, name: string) {
  const content = typeof data === 'string' ? data : new Uint8Array(data).buffer;
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download the corrected score exactly as held in memory, without practice transposition. Returns the file name. */
export function downloadScoreBackup(score: Score): string {
  const name = `${exportFileBase(score.title)}.musicxml`;
  download(musicXmlBackup(score.xml), MUSICXML_MIME, name);
  return name;
}

export type ExportSettings = {
  tempo: number;
  transpose: number;
  followRepeats: boolean;
  partInstruments: Record<string, InstrumentId>;
  solo: string | null;
  muted: string[];
  loopStart: number;
  loopEnd: number;
};

/**
 * Export MusicXML (always the full corrected, transposed score), MIDI or WAV.
 * Audio and MIDI excerpts play the selected measures once, without expanding repeats.
 */
export function useScoreExport(score: Score | null, settings: ExportSettings, setNotice: SetNotice) {
  const [exportScope, setExportScope] = useState<'full' | 'excerpt'>('full');
  const [exporting, setExporting] = useState(false);
  const { tempo, transpose, followRepeats, partInstruments, solo, muted, loopStart, loopEnd } = settings;
  const measureRange = exportScope === 'excerpt' ? { start: loopStart, end: loopEnd } : undefined;
  const invalidRange =
    measureRange !== undefined &&
    (!Number.isInteger(loopStart) ||
      !Number.isInteger(loopEnd) ||
      loopStart < 1 ||
      loopEnd < loopStart ||
      loopEnd > (score?.measures.length ?? 0));
  const options = score && {
    tempo,
    transpose,
    followRepeats,
    partInstruments,
    mutedParts: effectiveMutedParts(score, solo, muted),
    measureRange,
  };
  const handoff = score && options && !invalidRange ? describePracticeExport(score, options) : null;

  async function exportScore(format: 'xml' | 'midi' | 'wav') {
    if (!score || !options) return;
    setExporting(true);
    try {
      // Let the progress message render before synthesis starts.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      if (format === 'xml') {
        download(
          musicXmlBackup(transposeXml(score.xml, transpose)),
          'application/vnd.recordare.musicxml+xml',
          `${exportFileBase(score.title)}.musicxml`,
        );
      } else {
        if (!handoff)
          throw new Error(t('Choose valid whole numbers for the first and last measures before exporting.'));
        if (format === 'midi') download(exportMidi(score, options), 'audio/midi', `${handoff.filename}.mid`);
        else download(await scoreToWav(score, options), 'audio/wav', `${handoff.filename}.wav`);
      }
      setNotice({
        kind: 'info',
        text:
          format === 'xml'
            ? t(
                'Exported the full score as MusicXML, including corrections, transposition and repeat signs. The selected measure range does not apply.',
              )
            : measureRange
              ? t(
                  'Exported measures {start} to {end} as {format}, played once without repeats. The file uses your tempo, transposition, parts and instruments, without a count-in or metronome.',
                  { start: loopStart, end: loopEnd, format: format.toUpperCase() },
                )
              : t(
                  'Exported the full score as {format} with the current repeat settings, ignoring the practice loop. The file uses your tempo, transposition, parts and instruments, without a count-in or metronome.',
                  { format: format.toUpperCase() },
                ),
      });
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Export failed: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    } finally {
      setExporting(false);
    }
  }

  /** Reset to the full score when opening another document. */
  function reset() {
    setExportScope('full');
  }

  return { exportScope, setExportScope, exporting, exportScore, handoff, reset };
}

export type ScoreExport = ReturnType<typeof useScoreExport>;
