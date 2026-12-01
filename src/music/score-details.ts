import { t } from '../i18n/catalogs/music';
import { DOMParser, XMLSerializer, onWarningStopParsing, type Document, type Element } from '@xmldom/xmldom';

const children = (element: Element, tag?: string): Element[] =>
  Array.from(element.childNodes).filter((node) => node.nodeType === 1 && (!tag || node.nodeName === tag)) as Element[];
function documentForEdit(xml: string) {
  if (!xml.trim() || xml.length > 20 * 1024 * 1024)
    throw new Error(t('The score is empty or exceeds the 20 MB limit.'));
  if (/<!ENTITY\b/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml))
    throw new Error(t('XML with custom entities is not supported.'));
  let doc: Document;
  try {
    doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(
      xml.replace(/<!DOCTYPE[^>]*>/gi, ''),
      'application/xml',
    );
  } catch {
    throw new Error(t('Invalid MusicXML. Check that the file is complete.'));
  }
  const root = doc.documentElement;
  if (!root || root.tagName !== 'score-partwise')
    throw new Error(t('Only complete, valid score-partwise MusicXML is supported.'));
  const namespace = root.namespaceURI || '';
  if (namespace && namespace !== 'http://www.musicxml.org/ns/musicxml')
    throw new Error(t('External XML namespaces are not supported.'));
  for (const element of [root, ...Array.from(root.getElementsByTagName('*'))])
    if ((element.namespaceURI || '') !== namespace) throw new Error(t('External XML namespaces are not supported.'));
  return { doc, root };
}
/** Return only unclosed start elements. Closed lines and unrelated directions remain untouched. */
function openStarts(root: Element): Element[] {
  const open: Element[] = [];
  for (const part of children(root, 'part')) {
    const scopes = new Map<string, Element[]>();
    for (const measure of children(part, 'measure')) {
      for (const direction of children(measure, 'direction')) {
        const staff = children(direction, 'staff')[0]?.textContent?.trim() || '1';
        for (const type of children(direction, 'direction-type')) {
          for (const shift of children(type, 'octave-shift')) {
            const key = `${staff}:${shift.getAttribute('number') || '1'}`;
            const starts = scopes.get(key) || [];
            const action = shift.getAttribute('type');
            if (action === 'up' || action === 'down') {
              starts.push(shift);
              scopes.set(key, starts);
            } else if (action === 'stop') {
              starts.pop();
              if (starts.length) scopes.set(key, starts);
              else scopes.delete(key);
            }
          }
        }
      }
    }
    for (const starts of scopes.values()) open.push(...starts);
  }
  return open;
}
/** Explicit meter correction at one source measure. Never rewrites durations or future meter changes. */
export function updateTimeSignatureXml(
  xml: string,
  beats: number,
  beatType: number,
  options: { measure: number; sourcePartIds?: string[] },
): string {
  if (!Number.isInteger(beats) || beats < 1 || beats > 32 || ![1, 2, 4, 8, 16, 32, 64].includes(beatType))
    throw new Error(
      t('Invalid time signature. Use a numerator from 1 to 32 and a denominator of 1, 2, 4, 8, 16, 32 or 64.'),
    );
  if (!options || !Number.isInteger(options.measure) || options.measure < 1)
    throw new Error(t('Choose a source measure number starting at 1.'));
  const { doc, root } = documentForEdit(xml);
  const parts = children(root, 'part');
  const ids = options.sourcePartIds;
  if (ids && (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => typeof id !== 'string' || !id)))
    throw new Error(t('Invalid or duplicate source part ID.'));
  const selected = ids
    ? ids.map((id) => {
        const matches = parts.filter((part) => part.getAttribute('id') === id);
        if (matches.length !== 1) throw new Error(t('The source part ID is missing or duplicated.'));
        return matches[0];
      })
    : parts;
  if (!selected.length) throw new Error(t('The score has no source parts to correct.'));
  const create = (name: string) =>
    root.namespaceURI ? doc.createElementNS(root.namespaceURI, name) : doc.createElement(name);
  for (const part of selected) {
    const measure = children(part, 'measure')[options.measure - 1];
    if (!measure) throw new Error(t('The selected measure is outside the source part.'));
    const attributes = children(measure, 'attributes');
    const times = attributes.flatMap((attribute) => children(attribute, 'time'));
    if (
      times.length > 1 ||
      times.some(
        (time) =>
          time.hasAttribute('number') ||
          children(time, 'beats').length !== 1 ||
          children(time, 'beat-type').length !== 1 ||
          children(time).some((element) => !['beats', 'beat-type'].includes(element.tagName)),
      )
    )
      throw new Error(
        t('This measure has a composite or staff-specific time signature and cannot be corrected directly.'),
      );
    let time = times[0];
    if (time) {
      const before = children(measure).slice(0, children(measure).indexOf(time.parentNode as Element));
      if (before.some((element) => ['note', 'backup', 'forward'].includes(element.tagName)))
        throw new Error(t('Mid-measure time signatures cannot be corrected directly.'));
      children(time, 'beats')[0].textContent = String(beats);
      children(time, 'beat-type')[0].textContent = String(beatType);
      time.removeAttribute('symbol');
    } else {
      let attribute = attributes[0];
      if (!attribute) {
        attribute = create('attributes');
        measure.insertBefore(attribute, measure.firstChild);
      } else if (
        children(measure)
          .slice(0, children(measure).indexOf(attribute))
          .some((element) => ['note', 'backup', 'forward'].includes(element.tagName))
      )
        throw new Error(t('Mid-measure time signatures cannot be corrected directly.'));
      time = create('time');
      const numerator = create('beats');
      numerator.textContent = String(beats);
      time.appendChild(numerator);
      const denominator = create('beat-type');
      denominator.textContent = String(beatType);
      time.appendChild(denominator);
      const following = children(attribute).find(
        (element) => !['footnote', 'level', 'divisions', 'key'].includes(element.tagName),
      );
      attribute.insertBefore(time, following || null);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}
export function inspectOpenOctaveShifts(xml: string): number {
  return openStarts(documentForEdit(xml).root).length;
}
/** Explicit user-reviewed correction only. Does not infer intended pitches or alter closed lines. */
export function removeOpenOctaveShiftsXml(xml: string): string {
  const { doc, root } = documentForEdit(xml);
  const starts = openStarts(root);
  if (!starts.length) return xml;
  for (const start of starts) start.parentNode!.removeChild(start);
  return new XMLSerializer().serializeToString(doc);
}
