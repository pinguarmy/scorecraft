/**
 * Size policy for the durable local library. The server (server/library.ts) rejects any
 * score whose XML is over 8 MiB measured in UTF-8 bytes, not JavaScript string length:
 * CJK lyrics or part names can keep a score far below 8M characters and still push it over.
 * This is the single client-side copy of that limit. Never raise it here; the server decides.
 */
export const LIBRARY_MAX_XML_BYTES = 8 * 1024 * 1024;
const MIB = 1024 * 1024;

/** UTF-8 byte length without allocating a copy. Matches Buffer.byteLength and TextEncoder. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3; // a lone surrogate encodes as U+FFFD
    } else bytes += 3;
  }
  return bytes;
}

export type LibraryXmlFit = { bytes: number; limit: number; fits: boolean };

// Practice settings re-save the same XML many times; avoid recounting an 8 MiB string each time.
let lastChecked: { xml: string; bytes: number } | undefined;

/** Whether this MusicXML can be stored in the durable library, with its exact UTF-8 size. */
export function libraryXmlFit(xml: string, limit = LIBRARY_MAX_XML_BYTES): LibraryXmlFit {
  if (lastChecked?.xml !== xml) lastChecked = { xml, bytes: utf8ByteLength(xml) };
  return { bytes: lastChecked.bytes, limit, fits: lastChecked.bytes <= limit };
}

/** MiB for display. Over-limit sizes round up so a score one byte over never reads as exactly 8. */
export function formatMiB(bytes: number): string {
  const value = (bytes / MIB) * 100;
  const rounded = (bytes > LIBRARY_MAX_XML_BYTES ? Math.ceil(value) : Math.round(value)) / 100;
  return String(Number(rounded.toFixed(2)));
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
