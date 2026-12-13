import { t } from '../i18n/messages';
import { DOMParser, onWarningStopParsing, type Document, type Element } from '@xmldom/xmldom';

export const MAX_XML = 20 * 1024 * 1024;

export const children = (element: Element, tag?: string): Element[] =>
  Array.from(element.childNodes).filter((node) => node.nodeType === 1 && (!tag || node.nodeName === tag)) as Element[];
export const all = (element: Element, tag: string): Element[] => Array.from(element.getElementsByTagName(tag));

/**
 * Parse MusicXML text. Entity declarations are refused. The ordinary public DOCTYPE is dropped: the local
 * library refuses any XML with a DOCTYPE, so every parsed and edited score must be free of one.
 */
export function parseXml(xml: string): Document {
  if (!xml.trim() || xml.length > MAX_XML) throw new Error(t('The score is empty or exceeds the 20 MB limit.'));
  if (/<!ENTITY\s/i.test(xml) || /<!DOCTYPE[^>]*\[/i.test(xml))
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
  if (!doc.documentElement || doc.documentElement.tagName === 'parsererror')
    throw new Error(t('Invalid MusicXML. Check that the file is complete.'));
  return doc;
}
