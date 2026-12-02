import { t } from '../i18n/catalogs/app';
import { useState } from 'react';
import { exportMidi, scoreToWav, transposeXml } from '../music';
import type { Score } from '../music';
import type { InstrumentId } from '../music/instruments';
import { musicXmlBackup, MUSICXML_MIME } from '../practice/library-size';
import { describePracticeExport, musicXmlFilename } from './practice-export';
import { effectiveMutedParts } from './score-helpers';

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
  const name = musicXmlFilename(score.title);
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
export function useScoreExport(score: Score | null, settings: ExportSettings) {
  const [exportScope, setExportScope] = useState<'full' | 'excerpt'>('full');
  const [result, setResult] = useState<{
    status: 'pending' | 'downloaded' | 'error';
    name: string;
    error?: string;
  } | null>(null);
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
    if (!score || !options || result?.status === 'pending') return;
    if (format !== 'xml' && !handoff) {
      setResult({
        status: 'error',
        name: score.title,
        error: t('Choose valid whole numbers for the first and last measures before exporting.'),
      });
      return;
    }
    const name =
      format === 'xml'
        ? musicXmlFilename(score.title, transpose)
        : `${handoff!.filename}.${format === 'midi' ? 'mid' : 'wav'}`;
    setResult({ status: 'pending', name });
    try {
      // Let the progress message render before synthesis starts.
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      if (format === 'xml') {
        download(musicXmlBackup(transposeXml(score.xml, transpose)), 'application/vnd.recordare.musicxml+xml', name);
      } else {
        if (format === 'midi') download(exportMidi(score, options), 'audio/midi', name);
        else download(await scoreToWav(score, options), 'audio/wav', name);
      }
      setResult({ status: 'downloaded', name });
    } catch (e) {
      setResult({ status: 'error', name, error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Reset to the full score when opening another document. */
  function reset() {
    setExportScope('full');
    setResult((last) => (last?.status === 'pending' ? last : null));
  }

  return { exportScope, setExportScope, exporting: result?.status === 'pending', result, exportScore, handoff, reset };
}

export type ScoreExport = ReturnType<typeof useScoreExport>;
