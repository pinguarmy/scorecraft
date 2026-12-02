import { t } from '../i18n/catalogs/music';
import { getLocale } from '../i18n/runtime';
import type { ScorePart } from './types';
import { DOMParser, XMLSerializer, onWarningStopParsing, type Document, type Element } from '@xmldom/xmldom';

const MUSICXML_NAMESPACE = 'http://www.musicxml.org/ns/musicxml';
const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';
const MAX_XML_LENGTH = 20 * 1024 * 1024;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
const GENERIC_NAME = /^(?:voice|part|instrument)(?:\s*[-_#.:]?\s*\d+)?$/i;
const VOICE_NAMES: Record<string, string> = {
  soprano: 'Soprano',
  alto: 'Alto',
  tenor: 'Tenor',
  baritone: 'Baritone',
  bass: 'Bass',
};

/** Translate only explicit voice terms, retaining the source spelling; never infer from notes. */
export function translatePartName(raw: string): string {
  const name = raw.trim();
  const match = /^(Soprano|Alto|Tenor|Baritone|Bass)(?:\s*(\d+))?$/i.exec(name);
  if (!match || getLocale() === 'en') return name;
  return t('{voice}{number} ({source})', {
    voice: t(VOICE_NAMES[match[1].toLowerCase()]),
    number: match[2] ?? '',
    source: name,
  });
}

/** Generic or missing names already use their part number. */
export function displayPartName(raw: string, index: number): string {
  if (!Number.isSafeInteger(index) || index < 0) throw new Error(t('Part index must be a nonnegative integer.'));
  const name = raw.trim();
  return !name || GENERIC_NAME.test(name) ? t('Part {number}', { number: index + 1 }) : translatePartName(name);
}

/** Distinguish otherwise identical mixer rows and practice tracks without renaming the source score. */
export function distinguishPartNames(parts: ScorePart[]): ScorePart[] {
  const keys = parts.map((part) => part.name.normalize('NFC').toLowerCase());
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  return parts.map((part, i) =>
    repeated.has(keys[i])
      ? {
          ...part,
          get name() {
            return `${t('Part {number}', { number: i + 1 })} · ${part.name}`;
          },
        }
      : part,
  );
}

function children(element: Element, name?: string): Element[] {
  return Array.from(element.childNodes)
    .filter((node): node is Element => node.nodeType === 1)
    .filter((node) => !name || node.localName === name);
}

/** Update one source score-part name only. Split staff IDs must be mapped by the caller. */
export function updatePartNameXml(xml: string, sourcePartId: string, newName: string): string {
  if (typeof newName !== 'string' || CONTROL_CHARACTERS.test(newName))
    throw new Error(t('Part names cannot contain control characters.'));
  const name = newName.trim();
  if (Array.from(name).length < 1 || Array.from(name).length > 80)
    throw new Error(t('Part names must contain 1 to 80 characters.'));
  if (typeof sourcePartId !== 'string' || !sourcePartId.trim() || CONTROL_CHARACTERS.test(sourcePartId))
    throw new Error(t('Invalid source part ID.'));
  if (typeof xml !== 'string' || !xml.trim() || xml.length > MAX_XML_LENGTH)
    throw new Error(t('The score is empty or exceeds the 20 MB limit.'));
  if (/<!ENTITY\b/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml))
    throw new Error(t('XML with custom entities is not supported.'));
  let doc: Document;
  try {
    doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(xml, 'application/xml');
  } catch {
    throw new Error(t('Invalid MusicXML. Check that the file is complete.'));
  }
  const root = doc.documentElement;
  if (!root || root.localName !== 'score-partwise')
    throw new Error(t('Only complete, valid score-partwise MusicXML is supported.'));
  const namespace = root.namespaceURI || '';
  if (namespace && namespace !== MUSICXML_NAMESPACE) throw new Error(t('External XML namespaces are not supported.'));
  // Reject namespace lookalikes anywhere, including unused external declarations.
  for (const element of [root, ...Array.from(root.getElementsByTagName('*'))]) {
    if ((element.namespaceURI || '') !== namespace) throw new Error(t('External XML namespaces are not supported.'));
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.namespaceURI === XMLNS_NAMESPACE || attribute.name === 'xmlns') {
        if (![MUSICXML_NAMESPACE, XML_NAMESPACE].includes(attribute.value))
          throw new Error(t('External XML namespaces are not supported.'));
      } else if (attribute.namespaceURI && attribute.namespaceURI !== XML_NAMESPACE)
        throw new Error(t('External XML namespaces are not supported.'));
    }
  }
  const lists = children(root, 'part-list');
  if (lists.length !== 1) throw new Error(t('MusicXML must contain exactly one part-list.'));
  const matches = children(lists[0], 'score-part').filter((part) => part.getAttribute('id') === sourcePartId);
  if (matches.length !== 1)
    throw new Error(
      matches.length ? t('Cannot rename a part with a duplicate source ID.') : t('Source part ID not found.'),
    );
  const definition = matches[0];
  const names = children(definition, 'part-name');
  if (names.length > 1) throw new Error(t('Cannot rename a source part with multiple part-name elements.'));
  let target = names[0];
  if (!target) {
    const qualifiedName = definition.prefix ? `${definition.prefix}:part-name` : 'part-name';
    target = namespace ? doc.createElementNS(namespace, qualifiedName) : doc.createElement(qualifiedName);
    const identification = children(definition, 'identification')[0];
    definition.insertBefore(target, identification ? identification.nextSibling : definition.firstChild);
  }
  target.textContent = name;
  return new XMLSerializer().serializeToString(doc);
}
