/**
 * Join recognized MusicXML into one score with one part per instrument or voice.
 *
 * Audiveris links the staves of each system to the parts of the previous one by name and staff count.
 * When a choir score labels its voices "SOPRANO" on the first page, "S." later and nothing in between,
 * or when OCR reads "Ped." as "Fed.", each label starts a new part. The parts then hold mostly rests,
 * and a 4-voice anthem with organ can arrive with 28 parts. The same matching is needed when the
 * service exports pages in several runs because one page could not be read.
 *
 * Audiveris writes a `width` on each measure it drew and fills the absent parts of a system with
 * measure rests that have no width. That tells us which source parts appear in which system.
 * Going system by system, the parts that appear are matched in order to the parts found so far by
 * staff count, clef and name. Two source parts never merge if they ever appear in the same system,
 * so a merge cannot lose or overlap notes. When the input has no layout information, each document's
 * parts are kept as they are.
 */
import { DOMParser, XMLSerializer, onWarningStopParsing, type Document, type Element } from '@xmldom/xmldom';

export type AssembledScore = {
  xml: string;
  partsBefore: number;
  partsAfter: number;
  /** Where each input with measures starts: the zero-based index of its first measure. */
  starts: number[];
  /** A time signature the notes contradicted, replaced; or one added where none was read. */
  meter?: MeterRepair;
};
/** `from` is the recognized meter, absent when none was read; measures are 1-based positions. */
export type MeterRepair = { from?: string; to: string; firstMeasure: number; lastMeasure: number };

type Source = {
  key: string;
  doc: number;
  scorePart: Element;
  name: string;
  family: string;
  staves: number;
  /** Measure for each global slot of this source's document, if it has one. */
  measures: Map<number, Element>;
  /** Attribute state in force before each measure, by slot. */
  before: Map<number, AttributeState>;
  /** Systems (global indices) in which this part was drawn. */
  presence: Set<number>;
  firstClefs: Map<number, string>;
};

type Slot = { doc: number; number: string; measure: Element; system: number };

type AttributeState = {
  divisions?: string;
  key?: string;
  time?: string;
  staves?: string;
  clefs: Map<string, string>;
  transpose?: string;
};

type Logical = { sources: Source[]; presence: Set<number> };

const serializer = new XMLSerializer();

function elements(parent: Element, name?: string): Element[] {
  const result: Element[] = [];
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1 && (!name || (node as Element).localName === name)) result.push(node as Element);
  }
  return result;
}
function firstElement(parent: Element, name: string): Element | undefined {
  return elements(parent, name)[0];
}
function childText(parent: Element, name: string): string {
  return firstElement(parent, name)?.textContent?.trim() ?? '';
}

function parse(xml: string): Document {
  if (/<!ENTITY\s/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml)) throw new Error('Unsupported XML entities.');
  const doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(
    xml.replace(/<!DOCTYPE[^>]*>/gi, ''),
    'application/xml',
  );
  if (doc.documentElement?.localName !== 'score-partwise') throw new Error('Not a partwise MusicXML score.');
  return doc;
}

const families: Array<[string, string[]]> = [
  ['soprano', ['s', 'sop', 'sopr', 'soprano', 'soprani', 'sopranos', 'sorrano', 'tr', 'treble', 'trebles']],
  ['alto', ['a', 'alt', 'alto', 'altos', 'contralto']],
  ['tenor', ['t', 'ten', 'tenor', 'tenors', 'tenori']],
  ['bass', ['b', 'bs', 'bass', 'basses', 'bassi']],
  ['organ', ['org', 'organ', 'orgel', 'orgue', 'man', 'manual', 'manuals']],
  ['pedal', ['ped', 'pedal', 'pedals', 'fed']],
  ['piano', ['pno', 'pf', 'piano', 'pianoforte', 'klavier']],
];

/** True when a and b differ by at most one inserted, deleted or replaced letter. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

/**
 * Whether OCR letters could be a misreading of a family word: a long word with one letter wrong,
 * missing or extra (PIANQ), or a word cut short after at least three letters (BAS).
 */
function nearWord(letters: string, word: string): boolean {
  return (letters.length >= 3 && word.startsWith(letters)) || (word.length >= 5 && oneEditApart(letters, word));
}

/** Lowercase letters only; an empty result, "voice" or a stray OCR letter means "unnamed". */
function normalizedName(name: string): string {
  const letters = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (letters === 'voice') return '';
  if (letters.length === 1 && !'satb'.includes(letters)) return '';
  return letters;
}
function nameFamily(name: string): string {
  const letters = normalizedName(name);
  if (!letters) return '';
  const exact = families.find(([, words]) => words.includes(letters));
  if (exact) return exact[0];
  const near = families.filter(([, words]) => words.some((word) => nearWord(letters, word)));
  return near.length === 1 ? near[0][0] : letters;
}

function applyAttributes(state: AttributeState, attributes: Element): void {
  for (const child of elements(attributes)) {
    const xml = serializer.serializeToString(child);
    switch (child.localName) {
      case 'divisions':
        state.divisions = child.textContent?.trim();
        break;
      case 'key':
        state.key = xml;
        break;
      case 'time':
        state.time = xml;
        break;
      case 'staves':
        state.staves = child.textContent?.trim();
        break;
      case 'clef':
        state.clefs.set(child.getAttribute('number') || '1', xml);
        break;
      case 'transpose':
        state.transpose = xml;
        break;
    }
  }
}
function copyState(state: AttributeState): AttributeState {
  return { ...state, clefs: new Map(state.clefs) };
}

function isLayoutBreak(measure: Element): boolean {
  return elements(measure, 'print').some(
    (print) => print.getAttribute('new-system') === 'yes' || print.getAttribute('new-page') === 'yes',
  );
}

/** Quarter notes covered by a measure's notes, following backup and forward. */
function measureQuarters(measure: Element, divisions: number): number {
  let cursor = 0;
  let end = 0;
  let last = 0;
  for (const child of elements(measure)) {
    if (child.localName === 'backup') cursor -= Number(childText(child, 'duration')) || 0;
    else if (child.localName === 'forward') cursor += Number(childText(child, 'duration')) || 0;
    else if (child.localName === 'note') {
      const duration = Number(childText(child, 'duration')) || 0;
      if (firstElement(child, 'chord')) cursor = last;
      last = cursor;
      cursor += duration;
    }
    end = Math.max(end, cursor);
  }
  return end / Math.max(1, divisions);
}

function timeQuarters(timeXml: string | undefined): number | undefined {
  if (!timeXml) return undefined;
  const beats = /<beats>\s*([\d+]+)\s*<\/beats>/.exec(timeXml)?.[1];
  const type = Number(/<beat-type>\s*(\d+)\s*<\/beat-type>/.exec(timeXml)?.[1]);
  if (!beats || !type) return undefined;
  const total = beats.split('+').reduce((sum, value) => sum + Number(value), 0);
  return total > 0 ? (total * 4) / type : undefined;
}

/**
 * Score for matching a source part to a logical part: -Infinity when they cannot be the same part.
 * Equal staff counts are required, and the parts must never be drawn in the same system.
 */
function matchScore(source: Source, logical: Logical): number {
  const representative = logical.sources[0];
  if (representative.staves !== source.staves) return -Infinity;
  for (const system of source.presence) if (logical.presence.has(system)) return -Infinity;
  let score = 1;
  const names = logical.sources.map((item) => item.family).filter(Boolean);
  if (source.family && names.length) {
    if (names.some((family) => family !== source.family)) return -Infinity;
    score += 3;
  }
  const clefs = [...source.firstClefs.entries()];
  if (clefs.length && clefs.every(([staff, sign]) => representative.firstClefs.get(staff) === sign)) score += 1;
  return score;
}

/**
 * Align the parts of one system with the logical parts in order. Returns, for each system part,
 * the index of its logical part or -1 for a new part.
 */
function align(system: Source[], logical: Logical[], assignment: Map<Source, Logical>): number[] {
  const rows = system.length;
  const cols = logical.length;
  const score = (i: number, j: number) => {
    const assigned = assignment.get(system[i]);
    if (assigned) return assigned === logical[j] ? 1000 : -Infinity;
    return matchScore(system[i], logical[j]);
  };
  const best: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      const match = score(i, j);
      best[i][j] = Math.max(
        best[i + 1][j],
        best[i][j + 1],
        match === -Infinity ? -Infinity : match + best[i + 1][j + 1],
      );
    }
  }
  const result = new Array<number>(rows).fill(-1);
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    const match = score(i, j);
    if (match !== -Infinity && best[i][j] === match + best[i + 1][j + 1]) {
      result[i++] = j++;
    } else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return result;
}

/** The name to keep for joined parts: a correctly spelled family word if there is one, else the longest. */
function preferredName(logical: Logical): Source {
  const named = logical.sources.filter((source) => source.family);
  const spelled = (source: Source) => families.some(([, words]) => words.includes(normalizedName(source.name)));
  return (
    named.sort(
      (a, b) =>
        Number(spelled(b)) - Number(spelled(a)) || normalizedName(b.name).length - normalizedName(a.name).length,
    )[0] ?? logical.sources[0]
  );
}

/**
 * Combine recognized documents (pages or movements, in reading order) into one partwise score.
 * Throws if an input is not partwise MusicXML; callers keep the engine's own file in that case.
 * `repairMeter: false` leaves the time signatures as read, for a reading of pages from the middle
 * of a piece, which carry none of their own. `pages: true` says the inputs are pages that
 * splitPages cut from readings: what each page's opening attributes restate is left out.
 */
export function assembleRecognizedScore(
  inputs: string[],
  { repairMeter: repair = true, pages = false } = {},
): AssembledScore {
  if (!inputs.length) throw new Error('No recognized score.');
  const docs = inputs.map(parse);
  const sources: Source[] = [];
  const slots: Slot[] = [];
  const starts: number[] = [];
  let system = -1;

  docs.forEach((doc, docIndex) => {
    const root = doc.documentElement!;
    const partList = firstElement(root, 'part-list');
    const scoreParts = new Map(
      (partList ? elements(partList, 'score-part') : []).map((part) => [part.getAttribute('id') ?? '', part]),
    );
    const parts = elements(root, 'part');
    if (!parts.length) return;
    const keyed = parts.map((part) => {
      const seen = new Map<string, number>();
      return elements(part, 'measure').map((measure) => {
        const number = measure.getAttribute('number') ?? '';
        const count = (seen.get(number) ?? 0) + 1;
        seen.set(number, count);
        return { key: `${number}#${count}`, number, measure };
      });
    });
    const longest = keyed.reduce((a, b) => (b.length > a.length ? b : a));
    const slotOf = new Map<string, number>();
    const hasLayout = parts.some((part) => elements(part, 'measure').some((measure) => measure.hasAttribute('width')));
    const docStart = slots.length;
    if (!starts.includes(docStart)) starts.push(docStart);
    longest.forEach(({ key, number, measure }, index) => {
      if (index === 0 || keyed.some((part) => part.find((item) => item.key === key && isLayoutBreak(item.measure))))
        system++;
      slotOf.set(key, slots.length);
      slots.push({ doc: docIndex, number, measure, system });
    });
    const docSystems = new Set(slots.slice(docStart).map((slot) => slot.system));
    parts.forEach((part, partIndex) => {
      const id = part.getAttribute('id') ?? '';
      const scorePart = scoreParts.get(id);
      if (!scorePart) throw new Error(`Part ${id} is missing from the part list.`);
      const name = childText(scorePart, 'part-name');
      const measures = new Map<number, Element>();
      const before = new Map<number, AttributeState>();
      const presence = new Set<number>();
      const state: AttributeState = { clefs: new Map() };
      for (const { key, measure } of keyed[partIndex]) {
        const slot = slotOf.get(key);
        if (slot === undefined) continue;
        measures.set(slot, measure);
        before.set(slot, copyState(state));
        for (const attributes of elements(measure, 'attributes')) applyAttributes(state, attributes);
        if (!hasLayout || measure.hasAttribute('width')) presence.add(slots[slot].system);
      }
      if (!hasLayout) for (const value of docSystems) presence.add(value);
      // Describe the part by its clefs where it first appears, not by its final clefs.
      const firstSlot = [...measures.keys()].find((slot) => presence.has(slots[slot].system));
      const initial = firstSlot === undefined ? state : copyState(before.get(firstSlot)!);
      if (firstSlot !== undefined)
        for (const attributes of elements(measures.get(firstSlot)!, 'attributes')) applyAttributes(initial, attributes);
      const firstClefs = new Map(
        [...initial.clefs].map(([staff, clef]) => [Number(staff), /<sign>\s*([A-Za-z]+)/.exec(clef)?.[1] ?? '']),
      );
      sources.push({
        key: `${docIndex}:${id}`,
        doc: docIndex,
        scorePart,
        name,
        family: nameFamily(name),
        staves: Math.max(1, Number(state.staves) || 1),
        measures,
        before,
        presence,
        firstClefs,
      });
    });
  });
  if (!slots.length) throw new Error('The recognized score has no measures.');

  // Match the parts of each system, in reading order, to the logical parts found so far.
  const logical: Logical[] = [];
  const assignment = new Map<Source, Logical>();
  const systems = [...new Set(slots.map((slot) => slot.system))];
  for (const current of systems) {
    const present = sources.filter((source) => source.presence.has(current));
    // Resolve targets before inserting new parts shifts the indices.
    const targets = align(present, logical, assignment).map((index) => (index >= 0 ? logical[index] : undefined));
    let insertAt = 0;
    present.forEach((source, index) => {
      const existing = assignment.get(source);
      if (existing) {
        insertAt = logical.indexOf(existing) + 1;
        return;
      }
      const target = targets[index];
      if (target) {
        target.sources.push(source);
        for (const value of source.presence) target.presence.add(value);
        assignment.set(source, target);
        insertAt = logical.indexOf(target) + 1;
        return;
      }
      const created: Logical = { sources: [source], presence: new Set(source.presence) };
      logical.splice(insertAt, 0, created);
      assignment.set(source, created);
      insertAt++;
    });
  }
  // Parts that never appear (no layout in any system) still keep their own logical part.
  for (const source of sources) {
    if (!assignment.has(source)) {
      const created: Logical = { sources: [source], presence: new Set(source.presence) };
      logical.push(created);
      assignment.set(source, created);
    }
  }

  const output = writeScore(docs, slots, logical, pages);
  const meter = repair ? repairMeter(output) : undefined;
  return {
    xml: serializer.serializeToString(output),
    partsBefore: sources.length,
    partsAfter: logical.length,
    starts: starts.filter((start) => start < slots.length),
    ...(meter ? { meter } : {}),
  };
}

function writeScore(docs: Document[], slots: Slot[], logical: Logical[], dropRestated = false): Document {
  const output = docs[0];
  const root = output.documentElement!;
  for (const child of elements(root)) {
    if (child.localName === 'part-list' || child.localName === 'part') root.removeChild(child);
  }
  const partList = output.createElement('part-list');
  root.appendChild(partList);

  // Renumber later documents so measure numbers keep increasing.
  const numbers: string[] = [];
  let offset = 0;
  let docMax = 0;
  slots.forEach((slot, index) => {
    if (index > 0 && slot.doc !== slots[index - 1].doc) {
      offset = docMax;
    }
    const numeric = /^\d+$/.test(slot.number) ? Number(slot.number) : undefined;
    if (numeric !== undefined) {
      numbers.push(String(numeric + offset));
      docMax = Math.max(docMax, numeric + offset);
    } else numbers.push(slot.number);
  });

  logical.forEach((part, index) => {
    const id = `P${index + 1}`;
    const named = preferredName(part);
    const scorePart = output.importNode(named.scorePart, true) as Element;
    scorePart.setAttribute('id', id);
    const instrumentIds = new Map<string, string>();
    elements(scorePart, 'score-instrument').forEach((instrument, k) => {
      const next = `${id}-I${k + 1}`;
      instrumentIds.set(instrument.getAttribute('id') ?? '', next);
      instrument.setAttribute('id', next);
    });
    for (const midi of elements(scorePart, 'midi-instrument')) {
      midi.setAttribute('id', instrumentIds.get(midi.getAttribute('id') ?? '') ?? `${id}-I1`);
    }
    partList.appendChild(scorePart);
    const firstInstrument = elements(scorePart, 'score-instrument')[0]?.getAttribute('id');

    const element = output.createElement('part');
    element.setAttribute('id', id);
    root.appendChild(element);
    let current: Source | undefined;
    const emitted: AttributeState = { clefs: new Map() };
    slots.forEach((slot, index) => {
      const owner =
        part.sources.find((source) => source.presence.has(slot.system) && source.measures.has(index)) ??
        (current?.measures.has(index) ? current : undefined) ??
        part.sources.find((source) => source.measures.has(index));
      let measure: Element;
      if (owner) {
        measure = output.importNode(owner.measures.get(index)!, true) as Element;
        if (owner !== current) {
          const needed = difference(owner.before.get(index)!, emitted, output);
          if (dropRestated) {
            const known = copyState(emitted);
            if (needed) applyAttributes(known, needed);
            dropRestatements(measure, known);
          }
          if (needed) insertAttributes(measure, needed);
          current = owner;
        }
      } else {
        measure = restMeasure(output, slot, slots, emitted);
      }
      measure.setAttribute('number', numbers[index]);
      for (const attributes of elements(measure, 'attributes')) applyAttributes(emitted, attributes);
      if (firstInstrument) {
        for (const note of elements(measure, 'note')) {
          for (const instrument of elements(note, 'instrument')) instrument.setAttribute('id', firstInstrument);
        }
      }
      element.appendChild(measure);
    });
  });
  return output;
}

/** Remove from a measure's attributes what only restates `state`, the attributes in force before it. */
function dropRestatements(measure: Element, state: AttributeState): void {
  const known = copyState(state);
  for (const attributes of elements(measure, 'attributes')) {
    for (const child of elements(attributes)) {
      const xml = serializer.serializeToString(child);
      const text = child.textContent?.trim();
      const restated =
        (child.localName === 'divisions' && text === known.divisions) ||
        (child.localName === 'staves' && text === known.staves) ||
        (child.localName === 'key' && xml === known.key) ||
        (child.localName === 'time' && xml === known.time) ||
        (child.localName === 'transpose' && xml === known.transpose) ||
        (child.localName === 'clef' && xml === known.clefs.get(child.getAttribute('number') || '1'));
      if (restated) attributes.removeChild(child);
    }
    applyAttributes(known, attributes);
    if (!elements(attributes).length) measure.removeChild(attributes);
  }
}

/** Attributes the next source assumes but the merged part does not yet have. */
function difference(wanted: AttributeState, emitted: AttributeState, doc: Document): Element | undefined {
  const parts: string[] = [];
  if (wanted.divisions && wanted.divisions !== emitted.divisions)
    parts.push(`<divisions>${wanted.divisions}</divisions>`);
  if (wanted.key && wanted.key !== emitted.key) parts.push(wanted.key);
  if (wanted.time && wanted.time !== emitted.time) parts.push(wanted.time);
  if (wanted.staves && wanted.staves !== emitted.staves) parts.push(`<staves>${wanted.staves}</staves>`);
  for (const [staff, clef] of [...wanted.clefs.entries()].sort()) {
    if (emitted.clefs.get(staff) !== clef) parts.push(clef);
  }
  if (wanted.transpose && wanted.transpose !== emitted.transpose) parts.push(wanted.transpose);
  if (!parts.length) return undefined;
  const fragment = new DOMParser().parseFromString(`<attributes>${parts.join('')}</attributes>`, 'application/xml');
  return doc.importNode(fragment.documentElement!, true) as Element;
}

function insertAttributes(measure: Element, attributes: Element): void {
  let anchor = measure.firstChild;
  while (anchor && (anchor.nodeType !== 1 || (anchor as Element).localName === 'print')) anchor = anchor.nextSibling;
  measure.insertBefore(attributes, anchor);
}

/** A whole-measure rest for a part that has no measure here, as long as the reference measure. */
function restMeasure(doc: Document, slot: Slot, slots: Slot[], emitted: AttributeState): Element {
  const measure = doc.createElement('measure');
  const reference = slot.measure;
  if (reference.getAttribute('implicit') === 'yes') measure.setAttribute('implicit', 'yes');
  const referenceState: AttributeState = { clefs: new Map() };
  // Score-wide changes (key, time) written in the reference measure apply to every part.
  const changes: string[] = [];
  for (const attributes of elements(reference, 'attributes')) {
    applyAttributes(referenceState, attributes);
    for (const child of elements(attributes)) {
      if (child.localName === 'key' || child.localName === 'time') changes.push(serializer.serializeToString(child));
    }
  }
  let divisions = Number(emitted.divisions) || 0;
  const referenceDivisions = Number(referenceState.divisions) || divisionsBefore(slot, slots) || 1;
  const quarters =
    measureQuarters(reference, referenceDivisions) || timeQuarters(referenceState.time ?? emitted.time) || 4;
  const head: string[] = [];
  if (!divisions || !Number.isInteger(quarters * divisions)) {
    divisions = referenceDivisions;
    if (!Number.isInteger(quarters * divisions)) divisions *= 8;
    head.push(`<divisions>${divisions}</divisions>`);
  }
  head.push(...changes);
  const xml =
    (head.length ? `<attributes>${head.join('')}</attributes>` : '') +
    `<note><rest measure="yes"/><duration>${Math.round(quarters * divisions)}</duration><voice>1</voice></note>`;
  const fragment = new DOMParser().parseFromString(`<measure>${xml}</measure>`, 'application/xml');
  for (const child of elements(fragment.documentElement!)) measure.appendChild(doc.importNode(child, true));
  return measure;
}

/** Divisions in force in the reference part before this slot. */
function divisionsBefore(slot: Slot, slots: Slot[]): number | undefined {
  for (let index = slots.indexOf(slot); index >= 0 && slots[index].doc === slot.doc; index--) {
    for (const attributes of elements(slots[index].measure, 'attributes')) {
      const value = Number(childText(attributes, 'divisions'));
      if (value) return value;
    }
  }
  return undefined;
}

/**
 * Audiveris sometimes misreads a time signature, for example a cut-time sign as 6/4, and every
 * measure then looks too short; or it reads none. When the notes of a passage agree on another
 * length, use that meter instead. Only one passage is changed, the longest that qualifies: most of
 * its measures (pickup and last measure aside) must hold the same length, and almost none the
 * recognized one. Notes are never moved. Returns what changed, if anything.
 */
function repairMeter(doc: Document): MeterRepair | undefined {
  const parts = elements(doc.documentElement!, 'part');
  if (!parts.length) return undefined;
  // For each part and measure: the meter in force (as beats/beat-type) and the quarters its notes cover.
  const table = parts.map((part) => {
    let divisions = 1;
    let meter: string | undefined;
    return elements(part, 'measure').map((measure) => {
      for (const attributes of elements(measure, 'attributes')) {
        divisions = Number(childText(attributes, 'divisions')) || divisions;
        const time = firstElement(attributes, 'time');
        if (time && childText(time, 'beats') && childText(time, 'beat-type'))
          meter = `${childText(time, 'beats')}/${childText(time, 'beat-type')}`;
      }
      return { meter, quarters: Math.round(measureQuarters(measure, divisions) * 48) / 48 };
    });
  });
  const count = Math.min(...table.map((rows) => rows.length));
  const measures = Array.from({ length: count }, (_, index) => {
    const meters = new Map<string, number>();
    for (const rows of table) {
      const meter = rows[index].meter;
      if (meter) meters.set(meter, (meters.get(meter) ?? 0) + 1);
    }
    const meter = [...meters].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { meter, quarters: Math.max(...table.map((rows) => rows[index].quarters)) };
  });
  const passages: Array<{ meter?: string; start: number; end: number }> = [];
  measures.forEach(({ meter }, index) => {
    const last = passages.at(-1);
    if (last && last.meter === meter) last.end = index;
    else passages.push({ meter, start: index, end: index });
  });
  let best: { passage: (typeof passages)[number]; to: string } | undefined;
  for (const passage of passages) {
    const inner = measures.slice(passage.start + 1, passage.end).map((measure) => measure.quarters);
    if (inner.length < 4) continue;
    const lengths = new Map<number, number>();
    for (const quarters of inner) lengths.set(quarters, (lengths.get(quarters) ?? 0) + 1);
    const [usual, usualCount] = [...lengths].sort((a, b) => b[1] - a[1])[0];
    const written = timeQuarters(
      passage.meter &&
        `<beats>${passage.meter.split('/')[0]}</beats><beat-type>${passage.meter.split('/')[1]}</beat-type>`,
    );
    if (usual === written || usual < 1 || usual > 12 || usualCount < 0.6 * inner.length) continue;
    if (written !== undefined && (lengths.get(written) ?? 0) > 0.2 * inner.length) continue;
    const type = [Number(passage.meter?.split('/')[1]) || 4, 4, 8, 2].find((value) =>
      Number.isInteger((usual * value) / 4),
    );
    if (!type) continue;
    if (!best || passage.end - passage.start > best.passage.end - best.passage.start)
      best = { passage, to: `${(usual * type) / 4}/${type}` };
  }
  if (!best) return undefined;
  const { passage, to } = best;
  const [beats, beatType] = to.split('/');
  const quarters = (Number(beats) * 4) / Number(beatType);
  for (const part of parts) {
    const partMeasures = elements(part, 'measure').slice(passage.start, passage.end + 1);
    let placed = false;
    partMeasures.forEach((measure) => {
      for (const attributes of elements(measure, 'attributes')) {
        for (const time of elements(attributes, 'time')) {
          for (const child of elements(time)) time.removeChild(child);
          time.removeAttribute('symbol');
          for (const [name, value] of [
            ['beats', beats],
            ['beat-type', beatType],
          ]) {
            const element = doc.createElement(name);
            element.appendChild(doc.createTextNode(value));
            time.appendChild(element);
          }
          placed = true;
        }
      }
      if (measure.getAttribute('implicit') === 'yes') {
        let divisions = 1;
        for (const attributes of elements(measure, 'attributes'))
          divisions = Number(childText(attributes, 'divisions')) || divisions;
        if (Math.abs(measureQuarters(measure, divisions) - quarters) < 1e-6) measure.removeAttribute('implicit');
      }
    });
    if (!placed && partMeasures[0]) addTime(doc, partMeasures[0], beats, beatType);
  }
  return {
    ...(passage.meter ? { from: passage.meter } : {}),
    to,
    firstMeasure: passage.start + 1,
    lastMeasure: passage.end + 1,
  };
}

/** Put a time signature into a measure's attributes, after divisions and key as MusicXML orders them. */
function addTime(doc: Document, measure: Element, beats: string, beatType: string): void {
  let attributes = firstElement(measure, 'attributes');
  if (!attributes) {
    attributes = doc.createElement('attributes');
    insertAttributes(measure, attributes);
  }
  const time = doc.createElement('time');
  for (const [name, value] of [
    ['beats', beats],
    ['beat-type', beatType],
  ]) {
    const element = doc.createElement(name);
    element.appendChild(doc.createTextNode(value));
    time.appendChild(element);
  }
  const after = elements(attributes).filter((child) =>
    ['footnote', 'level', 'divisions', 'key'].includes(child.localName!),
  );
  const next = after.length ? after.at(-1)!.nextSibling : attributes.firstChild;
  attributes.insertBefore(time, next);
}

/**
 * How well the measures of a recognized score hold together. Audiveris places every note it reads in
 * time, and a misread symbol (a missed dot or flag, a stem taken for a barline, a note on a lost
 * staff) leaves its measure longer or shorter than the time signature says. So the notes in
 * measures that fill their time signature exactly are a fair count of what was read right, and
 * readings of the same page can be compared by it.
 */
export type ReadingQuality = {
  /** Notes (not rests) in the measures checked: all but a possible pickup and the last measure. */
  notes: number;
  /** Notes in checked measures whose length matches the time signature in force. */
  fittingNotes: number;
};

/**
 * Measure a reading. `opening` says that the score starts at the beginning of the piece, so its
 * first measure may be a pickup; `closing` that it ends with the piece, so its last measure may be
 * cut short. Neither is checked then. `meter` is the length in quarters of the time signature in
 * force where the reading starts, for pages read without the page that states it.
 */
export function readingQuality(
  xml: string,
  { opening = true, closing = true, meter: initial }: { opening?: boolean; closing?: boolean; meter?: number } = {},
): ReadingQuality {
  const quality: ReadingQuality = { notes: 0, fittingNotes: 0 };
  for (const part of elements(parse(xml).documentElement!, 'part')) {
    let divisions = 1;
    let meter = initial;
    const measures = elements(part, 'measure');
    measures.forEach((measure, index) => {
      for (const attributes of elements(measure, 'attributes')) {
        divisions = Number(childText(attributes, 'divisions')) || divisions;
        const time = firstElement(attributes, 'time');
        if (time) meter = timeQuarters(serializer.serializeToString(time)) ?? meter;
      }
      if ((opening && index === 0) || (closing && index === measures.length - 1) || meter === undefined) return;
      const notes = elements(measure, 'note').filter(
        (note) => !firstElement(note, 'rest') && !firstElement(note, 'grace'),
      ).length;
      quality.notes += notes;
      if (Math.abs(measureQuarters(measure, divisions) - meter) < 1 / 96) quality.fittingNotes += notes;
    });
  }
  return quality;
}

/** The length in quarters of the time signature in force at the start of a score's first part. */
export function openingMeter(xml: string): number | undefined {
  const part = elements(parse(xml).documentElement!, 'part')[0];
  const measure = part && elements(part, 'measure')[0];
  let meter: number | undefined;
  for (const attributes of measure ? elements(measure, 'attributes') : []) {
    const time = firstElement(attributes, 'time');
    if (time) meter = timeQuarters(serializer.serializeToString(time)) ?? meter;
  }
  return meter;
}

/**
 * The pages of a recognized score, each as a score of its own: the measures from one page break
 * (`<print new-page="yes">`) to the next. Each page opens with the attributes in force there, so
 * it reads correctly alone and assembleRecognizedScore can join pages taken from different
 * readings. Parts that a system leaves out (filled with rests when assembled) carry no page
 * break, so a break in any part counts. `breaks` adds measures that start a page too, such as
 * where each movement of an assembled score starts (AssembledScore.starts). A score without page
 * breaks, or whose parts differ in length, is one page.
 */
export function splitPages(xml: string, breaks: readonly number[] = []): string[] {
  const parts = elements(parse(xml).documentElement!, 'part');
  const counts = new Set(parts.map((part) => elements(part, 'measure').length));
  if (counts.size !== 1) return [xml];
  const starts = [0];
  elements(parts[0], 'measure').forEach((measure, index) => {
    if (
      index > 0 &&
      (breaks.includes(index) ||
        parts.some((part) =>
          elements(elements(part, 'measure')[index], 'print').some((print) => print.getAttribute('new-page') === 'yes'),
        ))
    )
      starts.push(index);
  });
  if (starts.length === 1) return [xml];
  return starts.map((start, page) => {
    const end = starts[page + 1] ?? Infinity;
    const doc = parse(xml);
    for (const part of elements(doc.documentElement!, 'part')) {
      const state: AttributeState = { clefs: new Map() };
      elements(part, 'measure').forEach((measure, index) => {
        if (index < start) {
          for (const attributes of elements(measure, 'attributes')) applyAttributes(state, attributes);
          part.removeChild(measure);
        } else if (index >= end) part.removeChild(measure);
        else if (index === start && start > 0) {
          const opening = difference(state, { clefs: new Map() }, doc);
          if (opening) insertAttributes(measure, opening);
        }
      });
    }
    return serializer.serializeToString(doc);
  });
}
