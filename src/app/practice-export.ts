import { t } from '../i18n/messages';
import type { Score } from '../music/types';
import { effectiveTempo } from '../music/tempo';

type Settings = {
  tempo: number;
  transpose: number;
  mutedParts: string[];
  measureRange?: { start: number; end: number };
};

// The download name must fit common filesystem component limits, including multi-byte titles.
const filenameBytes = new TextEncoder();
function filenameSegment(text: string, budget: number): string {
  const clean = text
    .replace(/[\\/:*?"<>|\p{Cc}\p{Bidi_Control}]/gu, '_')
    .trim()
    .replace(/\.+$/, '')
    .trimEnd();
  if (filenameBytes.encode(clean).length <= budget) return clean;
  let segment = '';
  let remaining = budget - 3; // UTF-8 ellipsis
  for (const character of clean) {
    remaining -= filenameBytes.encode(character).length;
    if (remaining < 0) break;
    segment += character;
  }
  return `${segment.trimEnd()}…`;
}

function shiftLabel(transpose: number): string {
  const shift = `${transpose > 0 ? '+' : ''}${transpose}`;
  return t(Math.abs(transpose) === 1 ? '{shift} semitone' : '{shift} semitones', { shift });
}

function filenameStem(title: string, suffix: string, extension: string): string {
  const stem = filenameSegment(title, 180 - filenameBytes.encode(suffix + extension).length - 1) || t('Untitled score');
  const reserved = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(stem);
  return `${reserved ? '_' : ''}${stem}${suffix}`;
}

export function musicXmlFilename(title: string, transpose = 0): string {
  return `${filenameStem(title, transpose ? ` - ${shiftLabel(transpose)}` : '', '.musicxml')}.musicxml`;
}

/** Describe the settings passed to both exporters, not the current playback loop. */
export function describePracticeExport(
  score: Pick<Score, 'title' | 'parts' | 'tempo' | 'measures'>,
  settings: Settings,
) {
  const { tempo, transpose, mutedParts, measureRange } = settings;
  const audible = score.parts.filter((part) => !mutedParts.includes(part.id));
  const muted = score.parts.filter((part) => mutedParts.includes(part.id));
  const onlyPart = audible.length === 1 ? audible[0].name : null;
  const mix = !audible.length
    ? t('No audible parts')
    : !muted.length
      ? t('All parts')
      : (onlyPart ??
        (muted.length === 1
          ? t('Without {part}', { part: muted[0].name })
          : audible.length === 2
            ? t('{first} and {second}', { first: audible[0].name, second: audible[1].name })
            : t('{count} parts audible', { count: audible.length })));
  const startTempo = score.measures[(measureRange?.start ?? 1) - 1]?.tempo;
  const speed =
    startTempo === undefined
      ? `${tempo} BPM`
      : t('Starts at {tempo} BPM', {
          tempo: Number(effectiveTempo(startTempo, score.tempo, tempo).toFixed(2)),
        });
  const key = shiftLabel(transpose);
  const range = measureRange
    ? measureRange.start === measureRange.end
      ? t('Measure {measure}', { measure: measureRange.start })
      : t('Measures {start}–{end}', measureRange)
    : t('Whole score');
  const title = score.title || t('Untitled score');
  const suffix = [
    filenameSegment(mix, 72),
    speed,
    ...(transpose ? [key] : []),
    ...(measureRange
      ? [
          measureRange.start === measureRange.end
            ? t('m {measure}', { measure: measureRange.start })
            : t('mm {start}-{end}', measureRange),
        ]
      : []),
  ].join(' - ');
  return {
    preview: [
      title,
      onlyPart && muted.length ? t('Only {part}', { part: onlyPart }) : mix,
      speed,
      range,
      transpose ? key : t('Original key'),
    ].join(' · '),
    filename: filenameStem(title, ` - ${suffix}`, '.wav'),
    allPartsMuted: !audible.length,
  };
}

/**
 * The backup file is the score exactly as ScoreCraft holds it: corrections included, practice
 * transposition not applied. The in-memory string may still declare the source file's encoding
 * (UTF-16, ISO-8859-1), but a download is always written as UTF-8, so the declaration must say so.
 */
export function musicXmlBackup(xml: string): string {
  return xml.replace(
    /^(\s*<\?xml\b[^?]*?\bencoding\s*=\s*)(["'])[^"']*\2/i,
    (_match, head: string, quote: string) => `${head}${quote}UTF-8${quote}`,
  );
}

export const MUSICXML_MIME = 'application/vnd.recordare.musicxml+xml';
