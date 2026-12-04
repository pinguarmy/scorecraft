import { t } from '../i18n/catalogs/music';
import { DOMParser, XMLSerializer, onWarningStopParsing, type Document, type Element, type Node } from '@xmldom/xmldom';
import { unzipSync } from 'fflate';
import type { Score, ScoreNote, ScoreMeasure, ScoreMeter } from './types';
import { buildRepeatPlayback } from './repeats';
import { displayPartName, distinguishPartNames } from './part-labels';
import { scoreDetailWarningKeys } from './capabilities';
import { clampTempo, TEMPO_MIN, TEMPO_MAX } from './tempo';
import { transposeFifths } from './key-signature';
export { displayPartName, translatePartName, updatePartNameXml } from './part-labels';
export { PLAYBACK_CAPABILITY_SUMMARY } from './capabilities';
export {
  INSTRUMENTS,
  DEFAULT_INSTRUMENT,
  isInstrumentId,
  loadInstrumentBank,
  scheduleInstrumentNote,
  getInstrumentWarnings,
} from './instruments';
export type { InstrumentId, InstrumentBank, InstrumentVoice } from './instruments';
export { inspectOpenOctaveShifts, removeOpenOctaveShiftsXml, updateTimeSignatureXml } from './score-details';
export type { Score, ScoreNote, ScorePart, ScoreMeasure, ScorePlayback, PlaybackSegment } from './types';
export { getPlaybackScore } from './playback';
export { excerptScore } from './excerpt';
export { exportMidi, scoreToWav } from './export';
export type { ExportOptions } from './export';
export { ScorePlayer } from './player';

type XmlDocument = Document;
type XmlElement = Element;
const MAX_XML = 20 * 1024 * 1024;
const serialize = (doc: XmlDocument) => new XMLSerializer().serializeToString(doc);
const all = (el: XmlElement, name: string): XmlElement[] => Array.from(el.getElementsByTagName(name));
const children = (el: XmlElement, name?: string): XmlElement[] =>
  Array.from(el.childNodes).filter((n) => n.nodeType === 1 && (!name || n.nodeName === name)) as XmlElement[];
const first = (el: XmlElement, name: string) => children(el, name)[0];
const text = (el: XmlElement | undefined, fallback = '') => el?.textContent?.trim() || fallback;
const value = (el: XmlElement, name: string, fallback = 0) => {
  const n = Number(text(first(el, name), String(fallback)));
  return Number.isFinite(n) ? n : fallback;
};

const quarterBeatsPerTempoUnit: Record<string, number> = {
  maxima: 32,
  long: 16,
  breve: 8,
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625,
  '128th': 0.03125,
  '256th': 0.015625,
  '512th': 0.0078125,
  '1024th': 0.00390625,
};
const temposAgree = (a: number, b: number) => Math.abs(a - b) <= 1e-7;
const hasNonzeroOffset = (element: XmlElement) =>
  children(element, 'offset').some((offset) => text(offset) === '' || Number(text(offset)) !== 0);

function explicitTempos(element: XmlElement, sounds: XmlElement[]): { bpm: number; supported: boolean }[] {
  // A sound tempo sets playback directly. It takes priority over the printed metronome mark.
  const tempoSounds = sounds.filter((sound) => sound.hasAttribute('tempo'));
  if (tempoSounds.length)
    return tempoSounds.map((sound) => ({
      bpm: Number(sound.getAttribute('tempo')),
      supported: !hasNonzeroOffset(sound) && !sound.hasAttribute('time-only'),
    }));
  return all(element, 'metronome').map((metro) => {
    const unit = text(first(metro, 'beat-unit'));
    const length = Object.hasOwn(quarterBeatsPerTempoUnit, unit) ? quarterBeatsPerTempoUnit[unit] : undefined;
    const dots = children(metro, 'beat-unit-dot').length;
    return {
      bpm: value(metro, 'per-minute', 0) * (length ?? 1) * (2 - 2 ** -dots),
      supported: length !== undefined && children(metro, 'beat-unit').length === 1,
    };
  });
}

/** MusicXML can place several beats/beat-type pairs in one time signature. */
function quarterBeatsPerMeasure(attributes: XmlElement): number | undefined {
  const time = first(attributes, 'time');
  if (!time) return;
  const numerators = children(time, 'beats');
  const denominators = children(time, 'beat-type');
  if (!numerators.length || numerators.length !== denominators.length) return;
  let total = 0;
  for (let i = 0; i < numerators.length; i++) {
    const beats = text(numerators[i])
      .split('+')
      .reduce((sum, group) => sum + Number(group), 0);
    const length = (beats * 4) / Number(text(denominators[i]));
    if (length <= 0 || !Number.isFinite(length)) return;
    total += length;
  }
  return Number.isFinite(total) ? total : undefined;
}

/** Keep the written pair separate from the quarter-beat length used for playback. */
function readMidiMeter(times: XmlElement[]): ScoreMeter | null {
  if (times.length !== 1 || times[0].hasAttribute('number') || first(times[0], 'senza-misura')) return null;
  const numerators = children(times[0], 'beats');
  const denominators = children(times[0], 'beat-type');
  if (numerators.length !== 1 || denominators.length !== 1) return null;
  const n = text(numerators[0]);
  const d = text(denominators[0]);
  if (!/^\+?\d+$/.test(n) || !/^\+?\d+$/.test(d)) return null;
  const numerator = Number(n);
  const denominator = Number(d);
  const exponent = Math.log2(denominator);
  if (
    numerator < 1 ||
    numerator > 255 ||
    !Number.isSafeInteger(denominator) ||
    !Number.isInteger(exponent) ||
    2 ** exponent !== denominator
  )
    return null;
  return { numerator, denominator };
}

function readWrittenKey(keys: XmlElement[]): ScoreMeasure['key'] {
  const key = keys[0];
  if (keys.length !== 1 || key.hasAttribute('number')) return null;
  const fields = children(key);
  if (fields.some((field) => !['fifths', 'mode', 'cancel'].includes(field.tagName))) return null;
  const fifthsFields = children(key, 'fifths');
  const modes = children(key, 'mode');
  const signedFifths = text(fifthsFields[0]);
  const mode = text(modes[0]);
  if (
    fifthsFields.length !== 1 ||
    modes.length !== 1 ||
    !/^[+-]?\d+$/.test(signedFifths) ||
    (mode !== 'major' && mode !== 'minor')
  )
    return null;
  const fifths = Number(signedFifths);
  return Math.abs(fifths) <= 7 ? { fifths, mode } : null;
}

function parseXml(xml: string): XmlDocument {
  if (!xml.trim() || xml.length > MAX_XML) throw new Error(t('The score is empty or exceeds the 20 MB limit.'));
  // MusicXML's ordinary public DOCTYPE is safe; external entity declarations are not.
  if (/<!ENTITY\s/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml))
    throw new Error(t('XML with custom entities is not supported.'));
  const clean = xml.replace(/<!DOCTYPE[^>]*>/gi, '');
  let doc: XmlDocument;
  try {
    doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(clean, 'application/xml');
  } catch {
    throw new Error(t('Invalid MusicXML. Check that the file is complete.'));
  }
  if (!doc.documentElement || doc.documentElement.tagName === 'parsererror')
    throw new Error(t('Invalid MusicXML. Check that the file is complete.'));
  return doc;
}
function xmlEncoding(bytes: Uint8Array): string {
  const [a, b, c, d] = bytes;
  // UTF-32 is not supported by TextDecoder; its LE BOM starts with the UTF-16LE BOM.
  if ((a === 0xff && b === 0xfe && c === 0 && d === 0) || (a === 0 && b === 0 && c === 0xfe && d === 0xff))
    return 'utf-32';
  if (a === 0xff && b === 0xfe) return 'utf-16le';
  if (a === 0xfe && b === 0xff) return 'utf-16be';
  if (a === 0xef && b === 0xbb && c === 0xbf) return 'utf-8';

  // Without a BOM, inspect only the leading ASCII-compatible XML declaration, not the score text.
  if (a === 0x3c && b === 0x3f && c === 0x78 && d === 0x6d && bytes[4] === 0x6c) {
    const end = bytes.indexOf(0x3e, 5);
    if (end !== -1 && bytes[end - 1] === 0x3f) {
      const declaration = new TextDecoder('ascii').decode(bytes.subarray(0, end + 1));
      const encoding =
        /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(['"])1\.\d+\1[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(['"])([A-Za-z][A-Za-z0-9._-]*)\2/.exec(
          declaration,
        )?.[3];
      if (encoding) return encoding;
    }
  }
  return 'utf-8';
}

function decoded(bytes: Uint8Array): string {
  try {
    return new TextDecoder(xmlEncoding(bytes), { fatal: true }).decode(bytes);
  } catch {
    throw new Error(
      t(
        'The XML encoding is unsupported or the file does not match it. Re-export the score as UTF-8 MusicXML and try again.',
      ),
    );
  }
}
function inputXml(input: string | ArrayBuffer | Uint8Array): string {
  if (typeof input === 'string') return input;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength > MAX_XML) throw new Error(t('The file exceeds the 20 MB limit.'));
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return decoded(bytes);
  let expanded = 0;
  const files = unzipSync(bytes, {
    filter: (entry) => {
      expanded += entry.originalSize;
      if (expanded > MAX_XML) throw new Error(t('The uncompressed MXL exceeds the 20 MB limit.'));
      return !entry.name.endsWith('/');
    },
  });
  const container = files['META-INF/container.xml'];
  if (container) {
    const root = parseXml(decoded(container)).documentElement;
    const rootfiles = root?.localName === 'container' && children(root).find((el) => el.localName === 'rootfiles');
    const path =
      rootfiles &&
      children(rootfiles)
        .find((el) => el.localName === 'rootfile')
        ?.getAttribute('full-path');
    if (!path || !Object.hasOwn(files, path))
      throw new Error(t('The MXL does not identify a primary score that is in the file. Re-export it as MusicXML.'));
    return decoded(files[path]);
  }
  // Some exporters omit the container. A single XML entry is unambiguous; ZIP order is not.
  const candidates = Object.keys(files).filter(
    (name) => /\.(musicxml|xml)$/i.test(name) && !name.startsWith('META-INF/'),
  );
  if (!candidates.length) throw new Error(t('No MusicXML score found in the MXL file.'));
  if (candidates.length > 1)
    throw new Error(
      t(
        'This MXL contains several XML files but does not identify the main score. Import the MusicXML file you want to practice.',
      ),
    );
  return decoded(files[candidates[0]]);
}
const pitchClasses: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function pitchMidi(pitch: XmlElement): number {
  const step = text(first(pitch, 'step'));
  if (!(step in pitchClasses)) throw new Error(t('The score contains an invalid pitch.'));
  return (value(pitch, 'octave', 4) + 1) * 12 + pitchClasses[step] + value(pitch, 'alter');
}

const accidentalSigns: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 1: '♯', 2: '𝄪' };

/** Use the written step, alteration and octave, not the key signature or rounded MIDI pitch. */
function writtenPitchName(pitch: XmlElement, note: XmlElement): string | undefined {
  const step = text(first(pitch, 'step'));
  const octave = text(first(pitch, 'octave'));
  const alterElement = first(pitch, 'alter');
  const alterText = text(alterElement, alterElement ? '' : '0');
  if (!Object.hasOwn(pitchClasses, step) || !/^[+-]?\d+$/.test(octave)) return;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(alterText)) return;
  const alter = Number(alterText);
  if (!Number.isFinite(alter)) return;
  if (alter === 0) return `${step}${text(first(note, 'accidental')) === 'natural' ? '♮' : ''}${octave}`;
  if (accidentalSigns[alter]) return `${step}${accidentalSigns[alter]}${octave}`;
  // Other alterations are semitone offsets. Do not guess an accidental sign for them.
  return `${step}${octave} (${alterText.startsWith('-') || alterText.startsWith('+') ? '' : '+'}${alterText})`;
}

/** Part-wide intervals at measure boundaries only. Numbered staves and mid-measure changes
 * require applying attributes in musical order across voices, not XML document order. */
function instrumentIntervals(part: XmlElement) {
  const changes = new Map<XmlElement, { semitones: number; keyFifths: number | null }>();
  for (const measure of children(part, 'measure')) {
    let atMeasureStart = true;
    for (const el of children(measure)) {
      if (el.tagName === 'note' || el.tagName === 'backup' || el.tagName === 'forward') atMeasureStart = false;
      if (el.tagName !== 'attributes') continue;
      for (const transpose of children(el, 'transpose')) {
        if (!atMeasureStart || changes.has(measure) || transpose.hasAttribute('number') || first(transpose, 'double'))
          return;
        const chromatic = Number(text(first(transpose, 'chromatic'), 'NaN'));
        const octave = first(transpose, 'octave-change');
        const octaveChange = octave ? Number(text(octave, 'NaN')) : 0;
        const interval = chromatic + 12 * octaveChange;
        if (![chromatic, octaveChange, interval].every(Number.isSafeInteger)) return;
        const diatonic = children(transpose, 'diatonic');
        const steps = text(diatonic[0]);
        const diatonicSteps =
          !diatonic.length && chromatic === 0
            ? 0
            : diatonic.length === 1 && /^[+-]?\d+$/.test(steps)
              ? Number(steps)
              : NaN;
        // E.g. a major second is two semitones and one letter step, or two fifths.
        // Octave changes do not affect the spelling of the key.
        const keyFifths = 7 * chromatic - 12 * diatonicSteps;
        changes.set(measure, { semitones: interval, keyFifths: Number.isSafeInteger(keyFifths) ? keyFifths : null });
      }
    }
  }
  return changes;
}

export async function readScore(input: string | ArrayBuffer | Uint8Array, _filename?: string): Promise<Score> {
  const doc = parseXml(inputXml(input));
  const root = doc.documentElement!;
  if (root.tagName !== 'score-partwise')
    throw new Error(t('Only score-partwise MusicXML is supported. Convert the score first.'));
  const warnings = new Set<string>();
  const warn = (message: string) => warnings.add(message);
  const partList = first(root, 'part-list');
  const definitions = partList ? children(partList, 'score-part') : [];
  const measures: ScoreMeasure[] = [];
  const sourceParts = children(root, 'part');
  const partIntervals = sourceParts.map(instrumentIntervals);
  const partMeasures = sourceParts.map((part, partIndex) => {
    let divisions = 1;
    let meter = 4;
    let writtenMeter: ScoreMeasure['meter'];
    let writtenKey: ScoreMeasure['key'];
    const intervals = partIntervals[partIndex];
    let keyFifths = intervals ? 0 : null;
    return children(part, 'measure').map((measure) => {
      let cursor = 0;
      let extent = 0;
      let previous = 0;
      let sawTime = false;
      let sawKey = false;
      let atMeasureStart = true;
      const interval = intervals?.get(measure);
      if (interval) keyFifths = interval.keyFifths;
      for (const element of children(measure)) {
        if (element.tagName === 'note' || element.tagName === 'backup' || element.tagName === 'forward')
          atMeasureStart = false;
        if (element.tagName === 'attributes') {
          divisions = Math.max(1, value(element, 'divisions', divisions));
          meter = quarterBeatsPerMeasure(element) ?? meter;
          const times = children(element, 'time');
          if (times.length) {
            writtenMeter = sawTime || Math.abs(cursor) > 1e-7 ? null : readMidiMeter(times);
            sawTime = true;
          }
          const keys = children(element, 'key');
          if (keys.length) {
            writtenKey = sawKey || !atMeasureStart ? null : readWrittenKey(keys);
            sawKey = true;
          }
        } else if (element.tagName === 'backup') cursor = Math.max(0, cursor - value(element, 'duration') / divisions);
        else if (element.tagName === 'forward') {
          cursor += value(element, 'duration') / divisions;
          extent = Math.max(extent, cursor);
        } else if (element.tagName === 'note' && !first(element, 'grace')) {
          const duration = Math.max(0, value(element, 'duration') / divisions);
          const chord = !!first(element, 'chord');
          const start = chord ? previous : cursor;
          if (!chord) {
            previous = start;
            cursor += duration;
          }
          extent = Math.max(extent, cursor, start + duration);
        }
      }
      if (extent > meter + 0.001)
        warn(
          'Some measures exceed the time signature. All notes are kept and aligned to the longest part. Check the rhythm against the original.',
        );
      const duration = measure.getAttribute('implicit') === 'yes' && extent > 0 ? extent : Math.max(meter, extent);
      const fifths = writtenKey && keyFifths !== null ? writtenKey.fifths + keyFifths : undefined;
      const key =
        writtenKey === undefined
          ? undefined
          : writtenKey && fifths !== undefined && Math.abs(fifths) <= 7
            ? { fifths, mode: writtenKey.mode }
            : null;
      return { duration, meter: writtenMeter, key };
    });
  });
  const measureCount = partMeasures.reduce((count, part) => Math.max(count, part.length), 0);
  let canonicalStart = 0;
  let measureLengthsDiffer = false;
  for (let index = 0; index < measureCount; index++) {
    const entries = partMeasures.map((part) => part[index]);
    const lengths = entries.flatMap((entry) => (entry ? [entry.duration] : []));
    const duration = lengths.reduce((longest, length) => Math.max(longest, length), 0);
    if (lengths.length !== partMeasures.length || lengths.some((length) => Math.abs(length - duration) > 0.001)) {
      measureLengthsDiffer = true;
      warn(
        'Measure lengths differ between parts. Aligning to the longest part may lengthen a measure. Check against the original.',
      );
    }
    // One conductor track can describe only a meter shared by all parts. Equal lengths do not imply equal meters.
    const writtenMeter = entries[0]?.meter;
    const meter = entries.every(
      (entry) =>
        entry &&
        (entry.meter === writtenMeter ||
          (entry.meter &&
            writtenMeter &&
            entry.meter.numerator === writtenMeter.numerator &&
            entry.meter.denominator === writtenMeter.denominator)),
    )
      ? writtenMeter
      : null;
    const concertKey = entries[0]?.key;
    const key = entries.every(
      (entry) =>
        entry &&
        (entry.key === concertKey ||
          (entry.key && concertKey && entry.key.fifths === concertKey.fifths && entry.key.mode === concertKey.mode)),
    )
      ? concertKey
      : null;
    measures.push({
      number: index + 1,
      startBeat: canonicalStart,
      duration,
      ...(meter !== undefined && { meter }),
      ...(key !== undefined && { key }),
    });
    canonicalStart += duration;
  }
  let firstTempoInXml: number | undefined;
  let variableTempo = false;
  let ambiguousTempo = false;
  let firstTempoMeasure = Infinity;
  const temposByMeasure = new Map<number, number>();
  let initialBeats = 4;
  let initialTimeSeen = false;
  const parts = sourceParts.flatMap((partEl, partIndex) => {
    const id = partEl.getAttribute('id') || `P${partIndex + 1}`;
    const def = definitions.find((el) => el.getAttribute('id') === id);
    const instrumentEl = def && all(def, 'midi-program')[0];
    const program = instrumentEl ? Math.max(0, Math.min(127, Number(text(instrumentEl)) - 1 || 0)) : 0;
    const percussionDefinitions = def
      ? children(def, 'midi-instrument').filter((element) => !!first(element, 'midi-unpitched'))
      : [];
    const percussionFor = (note: XmlElement): number | undefined => {
      const instrumentId = first(note, 'instrument')?.getAttribute('id');
      const matches = percussionDefinitions.filter((element) =>
        instrumentId ? element.getAttribute('id') === instrumentId : percussionDefinitions.length === 1,
      );
      if (matches.length !== 1) return undefined;
      const value = Number(text(first(matches[0], 'midi-unpitched'))) - 1;
      return Number.isInteger(value) && value >= 0 && value <= 127 ? value : undefined;
    };
    const notes: ScoreNote[] = [];
    const staffCount = Math.max(1, ...all(partEl, 'staves').map((el) => Number(text(el)) || 1));
    const openTies = new Map<string, ScoreNote>();
    const phraseNotes = new Map<string, { stream: string; staccato: boolean }>();
    const slurEvents: { scope: string; stream: string; beat: number; type: string }[] = [];
    let divisions = 1;
    let velocity = 84;
    let instrumentInterval = 0;
    const intervalsByMeasure = partIntervals[partIndex];
    if (!intervalsByMeasure)
      warn('Some parts use unsupported instrument transposition. Those parts play and export at written pitch.');
    children(partEl, 'measure').forEach((measureEl, measureIndex) => {
      instrumentInterval = intervalsByMeasure?.get(measureEl)?.semitones ?? instrumentInterval;
      const measureStart = measures[measureIndex].startBeat;
      const incomingVelocity = velocity;
      const firstNote = notes.length;
      const dynamicMarks: { beat: number; velocity: number }[] = [];
      let partWideDynamics = true;
      let cursor = 0;
      let extent = 0;
      let previousNoteStart = 0;
      let noteIndex = 0;
      for (const el of children(measureEl)) {
        if (el.tagName === 'attributes') {
          divisions = Math.max(1, value(el, 'divisions', divisions));
          const meter = quarterBeatsPerMeasure(el);
          if (meter !== undefined) {
            if (!initialTimeSeen) {
              initialBeats = meter;
              initialTimeSeen = true;
            } else if (meter !== initialBeats) warn('The time signature changes. Measure boundaries are preserved.');
          }
        } else if (el.tagName === 'backup') cursor = Math.max(0, cursor - value(el, 'duration') / divisions);
        else if (el.tagName === 'forward') {
          cursor += value(el, 'duration') / divisions;
          extent = Math.max(extent, cursor);
        } else if (el.tagName === 'direction' || el.tagName === 'sound') {
          const sounds = el.tagName === 'sound' ? [el] : all(el, 'sound');
          for (const { bpm, supported } of explicitTempos(el, sounds)) {
            if (!Number.isFinite(bpm) || bpm <= 0) continue;
            firstTempoInXml ??= bpm;
            variableTempo ||= !temposAgree(bpm, firstTempoInXml);
            // Do not move offset marks onto a barline or guess which part wins a conflict.
            const previous = temposByMeasure.get(measureIndex);
            ambiguousTempo ||=
              !supported ||
              Math.abs(cursor) > 1e-7 ||
              hasNonzeroOffset(el) ||
              (previous !== undefined && !temposAgree(bpm, previous));
            if (previous === undefined) {
              temposByMeasure.set(measureIndex, bpm);
              firstTempoMeasure = Math.min(firstTempoMeasure, measureIndex);
            }
          }
          const dynamicSound = sounds.find(
            (element) =>
              element.hasAttribute('dynamics') &&
              element.getAttribute('dynamics')!.trim() !== '' &&
              Number.isFinite(Number(element.getAttribute('dynamics'))) &&
              Number(element.getAttribute('dynamics')) >= 0,
          );
          const dynamics: Record<string, number> = { ppp: 24, pp: 36, p: 48, mp: 60, mf: 76, f: 92, ff: 108, fff: 120 };
          const symbol = all(el, 'dynamics')
            .flatMap((element) => children(element))
            .find((element) => Object.hasOwn(dynamics, element.tagName));
          if (dynamicSound || symbol) {
            velocity = dynamicSound
              ? Math.max(0, Math.min(127, Math.round(Number(dynamicSound.getAttribute('dynamics')) * 0.9)))
              : dynamics[symbol!.tagName];
            dynamicMarks.push({ beat: measureStart + cursor, velocity });
            // Keep the existing XML-order approximation when a mark has an explicit scope or offset.
            if (
              first(el, 'staff') ||
              first(el, 'voice') ||
              hasNonzeroOffset(el) ||
              (dynamicSound && (hasNonzeroOffset(dynamicSound) || dynamicSound.hasAttribute('time-only')))
            )
              partWideDynamics = false;
          }
          if (all(el, 'wedge').length) warn('Crescendos and diminuendos are not played.');
        } else if (el.tagName === 'note') {
          const noteId = `p${partIndex}-m${measureIndex}-n${noteIndex++}`;
          el.setAttribute('id', noteId);
          if (first(el, 'grace')) {
            warn('Grace notes are not played.');
            continue;
          }
          const chord = !!first(el, 'chord');
          const duration = Math.max(0, value(el, 'duration') / divisions);
          const start = chord ? previousNoteStart : cursor;
          if (!chord) {
            previousNoteStart = start;
            cursor += duration;
          }
          extent = Math.max(extent, start + duration, cursor);
          if (first(el, 'cue')) {
            warn('Cue notes are not played.');
            continue;
          }
          const pitch = first(el, 'pitch');
          const unpitched = first(el, 'unpitched');
          const percussion = unpitched ? percussionFor(el) : undefined;
          if (first(el, 'rest') || duration <= 0) continue;
          if (!pitch && percussion === undefined) {
            if (unpitched) warn('Some unpitched notes have no explicit midi-unpitched drum number and will not play.');
            continue;
          }
          const midi = percussion ?? pitchMidi(pitch!);
          const interval = percussion === undefined ? instrumentInterval : 0;
          if (midi % 1) warn('Microtones play at the nearest semitone.');
          const ties = [...children(el, 'tie'), ...all(el, 'tied')];
          const tieStart = ties.some((t) => t.getAttribute('type') === 'start');
          const tieStop = ties.some((t) => t.getAttribute('type') === 'stop');
          const tieKey = `${text(first(el, 'voice'), '1')}:${text(first(el, 'staff'), '1')}:${midi}:${interval}`;
          const prior = openTies.get(tieKey);
          const absolute = measureStart + start;
          const voice = text(first(el, 'voice'), '1');
          const staff = text(first(el, 'staff'), '1');
          const stream = `${staff}:${voice}`;
          const staccato = all(el, 'staccato').length > 0 || all(el, 'staccatissimo').length > 0;
          for (const slur of all(el, 'slur'))
            slurEvents.push({
              scope: `${staff}:${slur.getAttribute('number') || '1'}`,
              stream,
              beat: absolute,
              type: slur.getAttribute('type') || '',
            });
          if (tieStop && prior && Math.abs(prior.beat + prior.duration - absolute) < 0.001) {
            prior.duration += duration;
            prior.tie = 'merged';
            const phrase = phraseNotes.get(prior.id);
            if (phrase && staccato) phrase.staccato = true;
            if (!tieStart) openTies.delete(tieKey);
          } else {
            if (tieStop) warn('An unmatched tie plays as a separate note.');
            const writtenPitch = pitch && percussion === undefined ? writtenPitchName(pitch, el) : undefined;
            const note: ScoreNote = {
              id: noteId,
              partId: staffCount > 1 ? `${id}-staff${text(first(el, 'staff'), '1')}` : id,
              measure: measureIndex + 1,
              beat: absolute,
              duration,
              midi: Math.max(0, Math.min(127, Math.round(midi))),
              ...(writtenPitch !== undefined ? { writtenPitch } : {}),
              ...(interval ? { soundingMidi: Math.round(midi + interval) } : {}),
              velocity,
              ...(percussion !== undefined ? { percussion } : {}),
              ...(tieStart ? { tie: 'start' } : {}),
            };
            notes.push(note);
            phraseNotes.set(note.id, { stream, staccato });
            if (tieStart) openTies.set(tieKey, note);
          }
          if (all(el, 'ornaments').length || all(el, 'articulations').length)
            warn('Playback only partially supports ornaments, articulations and pedal effects.');
        }
      }
      if (partWideDynamics && dynamicMarks.length) {
        // A backup can put the next voice's attacks (or markings) earlier than those already read.
        dynamicMarks.sort((a, b) => a.beat - b.beat);
        let mark = 0;
        velocity = incomingVelocity;
        for (const note of notes.slice(firstNote).sort((a, b) => a.beat - b.beat)) {
          while (mark < dynamicMarks.length && dynamicMarks[mark].beat <= note.beat + 1e-7)
            velocity = dynamicMarks[mark++].velocity;
          note.velocity = velocity;
        }
        velocity = dynamicMarks[dynamicMarks.length - 1].velocity;
      }
    });
    if (openTies.size) warn('A tie has no end. Check the original score.');
    const openSlurs = new Map<string, (typeof slurEvents)[number]>();
    const ambiguous = new Set<string>();
    const intervals = new Map<string, { start: number; end: number }[]>();
    for (const event of slurEvents) {
      if (event.type === 'start') {
        if (openSlurs.has(event.scope)) ambiguous.add(event.scope);
        else openSlurs.set(event.scope, event);
      } else if (event.type === 'stop') {
        const prior = openSlurs.get(event.scope);
        if (prior && !ambiguous.has(event.scope) && prior.stream === event.stream && event.beat > prior.beat) {
          const list = intervals.get(event.stream) || [];
          list.push({ start: prior.beat, end: event.beat });
          intervals.set(event.stream, list);
        } else warn('Some slurs are open or have no clear voice; playback ignores them.');
        openSlurs.delete(event.scope);
        ambiguous.delete(event.scope);
      }
    }
    if (openSlurs.size) warn('Some slurs are open or have no clear voice; playback ignores them.');
    const streams = new Map<string, ScoreNote[]>();
    for (const note of notes) {
      const stream = phraseNotes.get(note.id)!.stream;
      const list = streams.get(stream) || [];
      list.push(note);
      streams.set(stream, list);
    }
    for (const [stream, list] of streams) {
      const spans = (intervals.get(stream) || []).sort((a, b) => a.start - b.start);
      if (!spans.length) continue;
      list.sort((a, b) => a.beat - b.beat);
      let spanIndex = 0;
      let coveredEnd = -Infinity;
      for (let index = 0; index < list.length;) {
        let next = index + 1;
        while (next < list.length && Math.abs(list[next].beat - list[index].beat) < 1e-7) next++;
        while (spanIndex < spans.length && spans[spanIndex].start <= list[index].beat + 1e-7)
          coveredEnd = Math.max(coveredEnd, spans[spanIndex++].end);
        if (next < list.length && list[next].beat <= coveredEnd + 1e-7) {
          for (let chord = index; chord < next; chord++) {
            const note = list[chord];
            if (
              note.percussion === undefined &&
              !phraseNotes.get(note.id)!.staccato &&
              Math.abs(note.beat + note.duration - list[next].beat) < 0.001
            )
              note.legato = true;
          }
        }
        index = next;
      }
    }
    const rawName = def ? text(first(def, 'part-name')) : '';
    const instrumentName = def ? text(all(def, 'instrument-name')[0]) : '';
    // Match source instrument names, independent of the selected interface language.
    const piano = /\bpiano\b|钢琴/i.test(`${rawName} ${instrumentName}`) || (!!instrumentEl && program <= 3);
    if (staffCount > 1)
      return Array.from({ length: staffCount }, (_, staff) => {
        const staffId = `${id}-staff${staff + 1}`;
        return {
          id: staffId,
          sourcePartId: id,
          get name() {
            const suffix =
              staffCount === 2 && piano
                ? staff === 0
                  ? t('Right hand')
                  : t('Left hand')
                : t('Staff {number}', { number: staff + 1 });
            return `${displayPartName(rawName, partIndex)} · ${suffix}`;
          },
          instrument: program,
          notes: notes.filter((note) => note.partId === staffId),
        };
      });
    return [
      {
        id,
        sourcePartId: id,
        get name() {
          return displayPartName(rawName, partIndex);
        },
        instrument: program,
        notes,
      },
    ];
  });
  if (!parts.length || !measures.length) throw new Error(t('The MusicXML has no readable parts or measures.'));
  let firstTempo = firstTempoInXml;
  let laterTempoOutOfRange = false;
  if (variableTempo) {
    if (ambiguousTempo || measureLengthsDiffer) {
      warn(
        'Some tempo markings cannot be aligned to shared measure starts. The whole score uses the first tempo marking.',
      );
    } else {
      // The first mark in score order supplies the opening tempo, even when early measures are unmarked.
      firstTempo = temposByMeasure.get(firstTempoMeasure)!;
      let activeTempo = firstTempo;
      for (const [index, measure] of measures.entries()) {
        activeTempo = temposByMeasure.get(index) ?? activeTempo;
        measure.tempo = activeTempo;
        laterTempoOutOfRange ||= !temposAgree(activeTempo, firstTempo) && clampTempo(activeTempo) !== activeTempo;
      }
    }
  }
  const tempo = clampTempo(firstTempo ?? 100);
  for (const warning of scoreDetailWarningKeys(root, firstTempo !== undefined)) warn(warning);
  if (all(root, 'pedal').length) warn('Playback does not apply sustain pedal markings.');
  const totalBeats = parts.reduce(
    (end, part) => part.notes.reduce((last, note) => Math.max(last, note.beat + note.duration), end),
    measures.reduce((end, measure) => Math.max(end, measure.startBeat + measure.duration), 0),
  );
  const repeatResult = buildRepeatPlayback(root, measures, totalBeats);
  const playback =
    measureLengthsDiffer && repeatResult.playback.expanded
      ? { segments: [{ sourceStart: 0, sourceEnd: totalBeats, playStart: 0 }], totalBeats, expanded: false }
      : repeatResult.playback;
  if (repeatResult.playback.expanded && !playback.expanded)
    warn('Part timelines differ. Playback follows the written order without repeats.');
  const sourceTitle = text(all(root, 'work-title')[0], text(all(root, 'movement-title')[0]));
  const sourceComposer = text(all(root, 'creator').find((el) => el.getAttribute('type') === 'composer'));
  return {
    playback,
    get title() {
      return sourceTitle || t('Untitled score');
    },
    get composer() {
      return sourceComposer || t('Unknown composer');
    },
    tempo,
    beatsPerMeasure: initialBeats,
    parts: distinguishPartNames(parts),
    measures,
    totalBeats,
    get warnings() {
      const messages = Array.from(warnings, (key) => t(key));
      if (firstTempo !== undefined && tempo !== firstTempo)
        messages.unshift(
          t('The first tempo marking is outside the supported range ({min}–{max} BPM). Using {tempo} BPM.', {
            min: TEMPO_MIN,
            max: TEMPO_MAX,
            tempo,
          }),
        );
      if (laterTempoOutOfRange)
        messages.push(
          t(
            'Some later tempo markings are outside the supported range ({min}–{max} BPM). Playback and export limit them to that range.',
            { min: TEMPO_MIN, max: TEMPO_MAX },
          ),
        );
      return [...messages, ...repeatResult.warnings];
    },
    xml: serialize(doc),
  };
}
function spellPitch(midi: number, fifths?: number) {
  const pitchNames = ['C', 'C', 'D', 'E', 'E', 'F', 'F', 'G', 'A', 'A', 'B', 'B'];
  const alters = [0, 1, 0, -1, 0, 0, 1, 0, -1, 0, -1, 0];
  const pc = ((midi % 12) + 12) % 12;
  let step = pitchNames[pc];
  let alter = alters[pc];
  if (fifths !== undefined) {
    const order = fifths < 0 ? ['B', 'E', 'A', 'D', 'G', 'C', 'F'] : ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
    const keyAlter = new Map(order.slice(0, Math.abs(fifths)).map((name) => [name, fifths < 0 ? -1 : 1]));
    let best = Infinity;
    for (const [name, natural] of Object.entries(pitchClasses)) {
      for (const accidental of [-1, 0, 1]) {
        if ((natural + accidental + 12) % 12 !== pc) continue;
        const cost =
          Math.abs(accidental - (keyAlter.get(name) || 0)) * 4 +
          Math.abs(accidental) * 0.1 +
          (accidental && Math.sign(accidental) !== Math.sign(fifths) ? 0.01 : 0);
        if (cost < best) {
          best = cost;
          step = name;
          alter = accidental;
        }
      }
    }
  }
  return { step, alter };
}
function setPitch(pitch: XmlElement, midi: number, fifths?: number, respectOctaveBounds = false): void {
  const doc = pitch.ownerDocument!;
  let { step, alter } = spellPitch(midi, fifths);
  const octave = () => (midi - pitchClasses[step] - alter) / 12 - 1;
  if (respectOctaveBounds && (octave() < 0 || octave() > 9)) ({ step, alter } = spellPitch(midi));
  for (const node of [...children(pitch)]) pitch.removeChild(node);
  const append = (name: string, content: string) => {
    const el = doc.createElement(name);
    el.appendChild(doc.createTextNode(content));
    pitch.appendChild(el);
  };
  append('step', step);
  if (alter) append('alter', String(alter));
  append('octave', String(octave()));
  // Let the notation renderer compute accidentals rather than retaining stale signs.
  const note = pitch.parentNode as XmlElement;
  for (const accidental of children(note, 'accidental')) note.removeChild(accidental);
}
function validSemitones(semitones: number): number {
  if (!Number.isFinite(semitones) || !Number.isInteger(semitones) || Math.abs(semitones) > 48)
    throw new Error(t('Transposition must be a whole number of semitones from -48 to 48.'));
  return semitones;
}
export function transposeXml(xml: string, semitones: number): string {
  validSemitones(semitones);
  const doc = parseXml(xml);
  if (semitones === 0) return serialize(doc);
  const root = doc.documentElement!;
  const octaveOnly = semitones % 12 === 0;
  // Shift signatures first, then spell each pitch against its active target key.
  const shiftedFifths = (source: number) => transposeFifths(source, semitones);
  const transposeChordPitch = (container: XmlElement, name: 'root' | 'bass', fifths: number) => {
    const step = first(container, `${name}-step`);
    const alter = first(container, `${name}-alter`);
    const sourceStep = text(step);
    const sourceAlter = Number(text(alter, '0'));
    if (!step || !Object.hasOwn(pitchClasses, sourceStep) || !Number.isInteger(sourceAlter)) return;
    const target = spellPitch(pitchClasses[sourceStep] + sourceAlter + semitones, fifths);
    step.textContent = target.step;
    if (target.alter) {
      const targetAlter = alter ?? doc.createElement(`${name}-alter`);
      targetAlter.textContent = String(target.alter);
      if (!alter) container.insertBefore(targetAlter, step.nextSibling);
    } else if (alter) {
      container.removeChild(alter);
    }
  };
  for (const part of children(root, 'part')) {
    let defaultKey = shiftedFifths(0);
    const staffKeys = new Map<string, number>();
    for (const measure of children(part, 'measure')) {
      for (const element of children(measure)) {
        if (element.tagName === 'attributes') {
          for (const key of children(element, 'key')) {
            const fifths = first(key, 'fifths');
            if (!fifths) continue;
            const next = shiftedFifths(Number(text(fifths)) || 0);
            if (!octaveOnly) fifths.textContent = String(next);
            const staff = key.getAttribute('number');
            if (staff) staffKeys.set(staff, next);
            else {
              defaultKey = next;
              staffKeys.clear();
            }
          }
        } else if (element.tagName === 'note') {
          const pitch = first(element, 'pitch');
          if (!pitch) continue;
          const midi = pitchMidi(pitch) + semitones;
          if (octaveOnly && midi >= 0 && midi <= 127) {
            const octave = first(pitch, 'octave');
            const target = Number(text(octave, 'NaN')) + semitones / 12;
            // The spelling may fall outside MusicXML's octave range even if the MIDI pitch fits.
            if (octave && Number.isInteger(target) && target >= 0 && target <= 9) {
              octave.textContent = String(target);
              continue;
            }
          }
          setPitch(
            pitch,
            Math.max(0, Math.min(127, Math.round(midi))),
            staffKeys.get(text(first(element, 'staff'), '1')) ?? defaultKey,
            octaveOnly,
          );
        } else if (element.tagName === 'harmony' && !octaveOnly) {
          const fifths = staffKeys.get(text(first(element, 'staff'), '1')) ?? defaultKey;
          const chordElements = children(element);
          // A harmony can contain several chord groups. Only transpose absolute pitch names.
          let absolute = false;
          for (const [index, chordElement] of chordElements.entries()) {
            if (chordElement.tagName === 'root') {
              absolute = text(chordElements[index + 1]) !== 'none';
              if (absolute) transposeChordPitch(chordElement, 'root', fifths);
            } else if (chordElement.tagName === 'numeral' || chordElement.tagName === 'function') {
              absolute = false;
            } else if (chordElement.tagName === 'bass' && absolute) {
              transposeChordPitch(chordElement, 'bass', fifths);
            }
          }
        }
      }
    }
  }
  return serialize(doc);
}
export function updateNoteXml(xml: string, noteId: string, midi: number): string {
  if (!Number.isInteger(midi) || midi < 0 || midi > 127)
    throw new Error(t('Pitch must be a MIDI integer from 0 to 127.'));
  const doc = parseXml(xml);
  const note = all(doc.documentElement!, 'note').find((el) => el.getAttribute('id') === noteId);
  const pitch = note && first(note, 'pitch');
  if (!pitch) throw new Error(t('Note not found. Reload the score and try again.'));
  // Keep the connected tied chain at the same pitch after a correction.
  const oldMidi = pitchMidi(pitch);
  let ancestor: Node | null = note;
  while (ancestor && ancestor.nodeName !== 'part') ancestor = ancestor.parentNode;
  const voice = text(first(note!, 'voice'), '1');
  const staff = text(first(note!, 'staff'), '1');
  const hasTie = (el: XmlElement, type: string) =>
    [...children(el, 'tie'), ...all(el, 'tied')].some((t) => t.getAttribute('type') === type);
  type TimedNote = { element: XmlElement; start: number; end: number };
  const records: TimedNote[] = [];
  const recordMeasures = new Map<XmlElement, number>();
  const measureLengths: number[] = [];
  // Read the same raw timing rules as readScore, including its shared longest-part
  // measure boundaries. Never bridge a gap introduced by rests or an overfull part.
  for (const part of children(doc.documentElement!, 'part')) {
    let divisions = 1;
    let meter = 4;
    children(part, 'measure').forEach((measure, measureIndex) => {
      let cursor = 0;
      let extent = 0;
      let previous = 0;
      for (const element of children(measure)) {
        if (element.tagName === 'attributes') {
          divisions = Math.max(1, value(element, 'divisions', divisions));
          meter = quarterBeatsPerMeasure(element) ?? meter;
        } else if (element.tagName === 'backup') cursor = Math.max(0, cursor - value(element, 'duration') / divisions);
        else if (element.tagName === 'forward') {
          cursor += value(element, 'duration') / divisions;
          extent = Math.max(extent, cursor);
        } else if (element.tagName === 'note' && !first(element, 'grace')) {
          const duration = Math.max(0, value(element, 'duration') / divisions);
          const chord = !!first(element, 'chord');
          const start = chord ? previous : cursor;
          if (!chord) {
            previous = start;
            cursor += duration;
          }
          extent = Math.max(extent, cursor, start + duration);
          if (first(element, 'cue')) continue;
          const p = first(element, 'pitch');
          if (
            part === ancestor &&
            p &&
            duration > 0 &&
            !first(element, 'rest') &&
            pitchMidi(p) === oldMidi &&
            text(first(element, 'voice'), '1') === voice &&
            text(first(element, 'staff'), '1') === staff
          ) {
            // Store measure index temporarily; offset after all parts establish boundaries.
            records.push({ element, start, end: start + duration });
            recordMeasures.set(element, measureIndex);
          }
        }
      }
      const duration = measure.getAttribute('implicit') === 'yes' && extent > 0 ? extent : Math.max(meter, extent);
      measureLengths[measureIndex] = Math.max(measureLengths[measureIndex] || 0, duration);
    });
  }
  let offset = 0;
  const measureStarts = measureLengths.map((duration) => {
    const start = offset;
    offset += duration;
    return start;
  });
  for (const record of records) {
    const start = measureStarts[recordMeasures.get(record.element)!];
    record.start += start;
    record.end += start;
  }
  const selected = records.find((record) => record.element === note);
  const starts = new Map<string, TimedNote[]>();
  const ends = new Map<string, TimedNote[]>();
  const timeKey = (beat: number) => beat.toFixed(6);
  for (const record of records) {
    const add = (map: Map<string, TimedNote[]>, beat: number) => {
      const key = timeKey(beat);
      const list = map.get(key) || [];
      list.push(record);
      map.set(key, list);
    };
    add(starts, record.start);
    add(ends, record.end);
  }
  const chain = new Set<TimedNote>();
  const pending = selected ? [selected] : [];
  while (pending.length) {
    const current = pending.pop()!;
    if (chain.has(current)) continue;
    chain.add(current);
    if (hasTie(current.element, 'start')) {
      const successors = (starts.get(timeKey(current.end)) || []).filter((record) => hasTie(record.element, 'stop'));
      const predecessors = (ends.get(timeKey(current.end)) || []).filter((record) => hasTie(record.element, 'start'));
      if (successors.length === 1 && predecessors.length === 1) pending.push(successors[0]);
    }
    if (hasTie(current.element, 'stop')) {
      const predecessors = (ends.get(timeKey(current.start)) || []).filter((record) => hasTie(record.element, 'start'));
      const successors = (starts.get(timeKey(current.start)) || []).filter((record) => hasTie(record.element, 'stop'));
      if (predecessors.length === 1 && successors.length === 1) pending.push(predecessors[0]);
    }
  }
  if (!selected) setPitch(pitch, midi);
  for (const record of chain) setPitch(first(record.element, 'pitch')!, midi);
  return serialize(doc);
}
