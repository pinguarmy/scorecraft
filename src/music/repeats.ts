import { t } from '../i18n/catalogs/music';
import type { Element } from '@xmldom/xmldom';
import type { ScoreMeasure, ScorePlayback } from './types';

const children = (element: Element, tag?: string): Element[] =>
  Array.from(element.childNodes).filter((node) => node.nodeType === 1 && (!tag || node.nodeName === tag)) as Element[];
const all = (element: Element, tag: string): Element[] => Array.from(element.getElementsByTagName(tag));
type Marker = { measure: number; direction: 'forward' | 'backward'; times: number };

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
  if (all(root, 'ending').length) return fallback('Alternate endings are not supported');
  const jumpAttributes = ['dacapo', 'dalsegno', 'segno', 'coda', 'tocoda', 'fine'];
  const jumpWords = /\bD\.?\s*[CS]\.?\b|da\s+capo|dal\s+segno|\bsegno\b|\bcoda\b/i;
  if (
    all(root, 'segno').length ||
    all(root, 'coda').length ||
    all(root, 'sound').some((sound) => jumpAttributes.some((attr) => sound.hasAttribute(attr))) ||
    all(root, 'words').some((words) => jumpWords.test(words.textContent || ''))
  )
    return fallback('D.C., D.S., segno and coda jumps are not supported');
  const parts = children(root, 'part');
  const topologies: Marker[][] = [];
  for (const part of parts) {
    const markers: Marker[] = [];
    const partMeasures = children(part, 'measure');
    let counted = 0;
    for (let index = 0; index < partMeasures.length; index++) {
      const seen = new Set<string>();
      for (const barline of children(partMeasures[index], 'barline')) {
        for (const repeat of children(barline, 'repeat')) {
          counted++;
          const direction = repeat.getAttribute('direction');
          const location = barline.getAttribute('location') || 'right';
          if (direction !== 'forward' && direction !== 'backward') return fallback('Invalid repeat direction');
          if ((direction === 'forward' && location !== 'left') || (direction === 'backward' && location !== 'right'))
            return fallback(
              'Unsupported repeat barline position: start repeats must be on the left and end repeats on the right',
            );
          if (seen.has(direction)) return fallback('A measure has duplicate or ambiguous repeat signs');
          seen.add(direction);
          const rawTimes = repeat.getAttribute('times');
          const times = rawTimes ? Number(rawTimes) : 2;
          if (!Number.isInteger(times) || times < 2 || times > 8)
            return fallback('Repeat count must be an integer from 2 to 8');
          markers.push({ measure: index, direction, times: direction === 'backward' ? times : 2 });
        }
      }
    }
    if (counted !== all(part, 'repeat').length) return fallback('A repeat sign is outside a valid barline');
    if (markers.length && partMeasures.length !== measures.length)
      return fallback('Parts have different measure counts, so the repeat range is unclear');
    // MusicXML child order can put the right barline before the left one.
    markers.sort(
      (a, b) => a.measure - b.measure || (a.direction === b.direction ? 0 : a.direction === 'forward' ? -1 : 1),
    );
    topologies.push(markers);
  }
  if (!topologies.some((markers) => markers.length)) return { playback: straight, warnings: [] };
  if (topologies.some((markers) => JSON.stringify(markers) !== JSON.stringify(topologies[0])))
    return fallback('Repeat signs differ between parts');
  const regions: { start: number; end: number; times: number }[] = [];
  let open: number | undefined;
  let priorEnd = -1;
  for (const marker of topologies[0]) {
    if (marker.direction === 'forward') {
      if (open !== undefined) return fallback('Nested or overlapping repeats are not supported');
      open = marker.measure;
    } else {
      if (open === undefined && priorEnd >= 0) return fallback('A later repeat has no clear starting point');
      const start = open ?? 0;
      if (start <= priorEnd || start > marker.measure) return fallback('Repeat ranges overlap or are out of order');
      regions.push({ start, end: marker.measure, times: marker.times });
      priorEnd = marker.measure;
      open = undefined;
    }
  }
  if (open !== undefined) return fallback('A start repeat has no matching end repeat');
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
        for (let measure = region.start; measure <= region.end; measure++)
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
