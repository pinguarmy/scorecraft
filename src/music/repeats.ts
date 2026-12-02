import { t } from '../i18n/catalogs/music';
import type { Element } from '@xmldom/xmldom';
import type { ScoreMeasure, ScorePlayback } from './types';

const children = (element: Element, tag?: string): Element[] =>
  Array.from(element.childNodes).filter((node) => node.nodeType === 1 && (!tag || node.nodeName === tag)) as Element[];
const all = (element: Element, tag: string): Element[] => Array.from(element.getElementsByTagName(tag));
type Marker =
  | { measure: number; kind: 'forward' | 'backward'; times: number }
  | { measure: number; kind: 'start' | 'stop' | 'discontinue'; number: '1' | '2' };
type Region = { start: number; end: number; times: number; firstEnding?: number };
const unsupportedEndings = 'Only paired first and second endings on a two-pass repeat are supported';
// Read each measure from left to right, regardless of the XML child order.
const markerOrder = { forward: 0, start: 1, stop: 2, discontinue: 2, backward: 3 };

function readMarkers(partMeasures: Element[]): Marker[] | string {
  const markers: Marker[] = [];
  for (const [measure, element] of partMeasures.entries()) {
    const local: Marker[] = [];
    for (const barline of children(element, 'barline')) {
      const location = barline.getAttribute('location') ?? 'right';
      for (const sign of children(barline)) {
        if (sign.nodeName === 'repeat') {
          const kind = sign.getAttribute('direction');
          if (kind !== 'forward' && kind !== 'backward') return 'Invalid repeat direction';
          if ((kind === 'forward' && location !== 'left') || (kind === 'backward' && location !== 'right'))
            return 'Unsupported repeat barline position: start repeats must be on the left and end repeats on the right';
          const raw = sign.getAttribute('times')?.trim() ?? '2';
          const times = Number(raw);
          if (!/^\+?\d+$/.test(raw) || times < 2 || times > 8) return 'Repeat count must be an integer from 2 to 8';
          local.push({ measure, kind, times });
        } else if (sign.nodeName === 'ending') {
          const number = sign.getAttribute('number')?.trim();
          const kind = sign.getAttribute('type');
          if (number !== '1' && number !== '2') return unsupportedEndings;
          if (kind !== 'start' && kind !== 'stop' && kind !== 'discontinue') return unsupportedEndings;
          if (location !== (kind === 'start' ? 'left' : 'right')) return unsupportedEndings;
          local.push({ measure, kind, number });
        }
      }
    }
    local.sort((a, b) => markerOrder[a.kind] - markerOrder[b.kind]);
    if (local.some((mark, i) => i > 0 && markerOrder[mark.kind] === markerOrder[local[i - 1].kind]))
      return 'A measure has duplicate or ambiguous repeat signs';
    markers.push(...local);
  }
  return markers;
}

function closesEnding(mark: Marker | undefined, number: '1' | '2') {
  return (mark?.kind === 'stop' || mark?.kind === 'discontinue') && mark.number === number;
}

function readRegions(markers: Marker[]): Region[] | string {
  const regions: Region[] = [];
  let priorEnd = -1;
  let i = 0;
  while (i < markers.length) {
    const forward = markers[i].kind === 'forward' ? markers[i++] : undefined;
    if (!forward && priorEnd >= 0) return 'A later repeat has no clear starting point';
    const start = forward?.measure ?? 0;
    if (start <= priorEnd) return 'Repeat ranges overlap or are out of order';
    const next = markers[i++];
    if (!next) return 'A start repeat has no matching end repeat';
    if (next.kind === 'forward') return 'Nested or overlapping repeats are not supported';
    if (next.kind === 'backward') {
      regions.push({ start, end: next.measure, times: next.times });
      priorEnd = next.measure;
      continue;
    }

    // The complete pair must be the next five marks; no nested repeats or intervening brackets.
    const closeFirst = markers[i++];
    const backward = markers[i++];
    const second = markers[i++];
    const closeSecond = markers[i++];
    if (
      next.kind !== 'start' ||
      next.number !== '1' ||
      next.measure <= start ||
      !closesEnding(closeFirst, '1') ||
      backward?.kind !== 'backward' ||
      backward.measure !== closeFirst.measure ||
      backward.times !== 2 ||
      (forward?.kind === 'forward' && forward.times !== 2) ||
      second?.kind !== 'start' ||
      second.number !== '2' ||
      second.measure !== backward.measure + 1 ||
      !closesEnding(closeSecond, '2')
    )
      return unsupportedEndings;
    regions.push({ start, end: backward.measure, times: 2, firstEnding: next.measure });
    priorEnd = closeSecond.measure;
  }
  return regions;
}

/** Deliberately supports only unambiguous, non-nested ordinary barline repeats. */
export function buildRepeatPlayback(
  root: Element,
  measures: ScoreMeasure[],
  totalBeats: number,
): { playback: ScorePlayback; warnings: string[] } {
  const straight: ScorePlayback = {
    segments: [{ sourceStart: 0, sourceEnd: totalBeats, playStart: 0 }],
    totalBeats,
    expanded: false,
  };
  const fallback = (reason: string) => ({
    playback: straight,
    get warnings() {
      return [t('{reason}. Playback follows the written order without repeats.', { reason: t(reason) })];
    },
  });
  const jumpAttributes = ['dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine'];
  const jumpWords = /\bD\.?\s*[CS]\.?\b|da\s+capo|dal\s+segno|\bsegno\b|\bcoda\b/i;
  if (
    all(root, 'segno').length ||
    all(root, 'coda').length ||
    all(root, 'sound').some((sound) => jumpAttributes.some((attr) => sound.hasAttribute(attr))) ||
    all(root, 'words').some((words) => jumpWords.test(words.textContent || ''))
  )
    return fallback('D.C., D.S., segno and coda jumps are not supported');
  let unaccounted = all(root, 'repeat').length + all(root, 'ending').length;
  if (!unaccounted) return { playback: straight, warnings: [] };
  let topology: Marker[] | undefined;
  let signature: string | undefined;
  for (const part of children(root, 'part')) {
    const partMeasures = children(part, 'measure');
    if (partMeasures.length !== measures.length)
      return fallback('Parts have different measure counts, so the repeat range is unclear');
    const markers = readMarkers(partMeasures);
    if (typeof markers === 'string') return fallback(markers);
    unaccounted -= markers.length;
    const current = JSON.stringify(markers);
    if (signature !== undefined && current !== signature) return fallback('Repeat signs differ between parts');
    topology ??= markers;
    signature = current;
  }
  if (unaccounted || !topology) return fallback('A repeat sign is outside a valid barline');
  const regions = readRegions(topology);
  if (typeof regions === 'string') return fallback(regions);
  let sourceEnd = 0;
  for (const measure of measures) {
    if (
      !Number.isFinite(measure.startBeat) ||
      !Number.isFinite(measure.duration) ||
      measure.duration <= 0 ||
      Math.abs(measure.startBeat - sourceEnd) > 1e-6
    )
      return fallback('The source measures have gaps or invalid durations');
    sourceEnd = measure.startBeat + measure.duration;
  }
  if (!Number.isFinite(totalBeats) || sourceEnd > totalBeats + 1e-6)
    return fallback('The total duration does not match the source measures');
  const segments: ScorePlayback['segments'] = [];
  let playStart = 0;
  const append = (index: number) => {
    const measure = measures[index];
    segments.push({ sourceStart: measure.startBeat, sourceEnd: measure.startBeat + measure.duration, playStart });
    playStart += measure.duration;
    return segments.length <= 10000;
  };
  const starts = new Map(regions.map((region) => [region.start, region]));
  for (let index = 0; index < measures.length;) {
    const region = starts.get(index);
    if (region) {
      for (let pass = 0; pass < region.times; pass++) {
        // On pass two, skip the first ending and continue at the adjacent second ending.
        const end = pass === 1 && region.firstEnding !== undefined ? region.firstEnding - 1 : region.end;
        for (let measure = region.start; measure <= end; measure++)
          if (!append(measure)) return fallback('Expanding repeats exceeds the safety limit of 10000 segments');
      }
      index = region.end + 1;
    } else {
      if (!append(index)) return fallback('Expanding repeats exceeds the safety limit of 10000 segments');
      index++;
    }
  }
  if (sourceEnd < totalBeats) {
    if (segments.length >= 10000) return fallback('Expanding repeats exceeds the safety limit of 10000 segments');
    segments.push({ sourceStart: sourceEnd, sourceEnd: totalBeats, playStart });
    playStart += totalBeats - sourceEnd;
  }
  return { playback: { segments, totalBeats: playStart, expanded: true }, warnings: [] };
}
