import { t } from '../i18n/catalogs/app';
// Small MusicXML edits and lookups used by the UI.
// Use DOMParser and XMLSerializer in the browser. Tests can supply the @xmldom/xmldom equivalents.

export type XmlDom = {
  parse(xml: string): Document;
  serialize(doc: Document): string;
};

export const browserXmlDom: XmlDom = {
  parse: (xml) => new DOMParser().parseFromString(xml, 'application/xml'),
  serialize: (doc) => new XMLSerializer().serializeToString(doc),
};

const elementChildren = (node: Element) =>
  Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1);

const supportedBeatTypes = [1, 2, 4, 8, 16, 32, 64];

/**
 * Initialize the time signature editor from the first <time> in the score.
 * Default each field to 4 if the numerator is outside 1–32 or the denominator is unsupported, respectively.
 */
export function readInitialMeter(xml: string, dom: XmlDom = browserXmlDom) {
  const doc = dom.parse(xml);
  const time = doc.getElementsByTagName('time')[0];
  const beats = Number(time?.getElementsByTagName('beats')[0]?.textContent);
  const beatType = Number(time?.getElementsByTagName('beat-type')[0]?.textContent);
  return {
    beats: Number.isInteger(beats) && beats >= 1 && beats <= 32 ? beats : 4,
    beatType: supportedBeatTypes.includes(beatType) ? beatType : 4,
  };
}

/**
 * Write work/work-title and identification/creator[type=composer], creating missing elements.
 * Trim both fields and limit each to 200 characters. Give a blank title the localized untitled score name.
 * Return the serialized MusicXML or throw if the source cannot be parsed.
 */
export function editScoreMetadata(
  xml: string,
  drafts: { title: string; composer: string },
  dom: XmlDom = browserXmlDom,
): string {
  const doc = dom.parse(xml);
  if (doc.getElementsByTagName('parsererror').length) throw new Error(t('Could not parse the original MusicXML.'));
  const root = doc.documentElement;
  // Added elements join the root's namespace, so a default xmlns is not reset with xmlns="".
  const create = (name: string) =>
    root.namespaceURI ? doc.createElementNS(root.namespaceURI, name) : doc.createElement(name);
  // Place a new element before the first sibling that MusicXML orders after it; otherwise append.
  const insertBefore = (parent: Element, node: Element, laterNames: string[]) =>
    parent.insertBefore(node, elementChildren(parent).find((el) => laterNames.includes(el.tagName)) ?? null);
  let work = elementChildren(root).find((el) => el.tagName === 'work');
  if (!work) {
    work = create('work');
    root.insertBefore(work, root.firstChild);
  }
  let title = elementChildren(work).find((el) => el.tagName === 'work-title');
  if (!title) {
    title = create('work-title');
    insertBefore(work, title, ['opus']);
  }
  title.textContent = drafts.title.trim().slice(0, 200) || t('Untitled score');
  let identification = elementChildren(root).find((el) => el.tagName === 'identification');
  if (!identification) {
    identification = create('identification');
    insertBefore(root, identification, ['defaults', 'credit', 'part-list', 'part']);
  }
  let composer = elementChildren(identification).find(
    (el) => el.tagName === 'creator' && el.getAttribute('type') === 'composer',
  );
  if (!composer) {
    composer = create('creator');
    composer.setAttribute('type', 'composer');
    insertBefore(identification, composer, ['rights', 'encoding', 'source', 'relation', 'miscellaneous']);
  }
  composer.textContent = drafts.composer.trim().slice(0, 200);
  return dom.serialize(doc);
}

/** Read the part-name from a source score-part. Return undefined if it has no name. */
export function sourcePartName(xml: string, sourcePartId: string, dom: XmlDom = browserXmlDom) {
  const doc = dom.parse(xml);
  const source = Array.from(doc.getElementsByTagName('score-part')).find(
    (item) => item.getAttribute('id') === sourcePartId,
  );
  return source?.getElementsByTagName('part-name')[0]?.textContent || undefined;
}
