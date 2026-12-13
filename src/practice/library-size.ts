/**
 * Size policy for the durable local library. The server (server/library.ts) rejects any
 * score whose XML is over 8 MiB measured in UTF-8 bytes, not JavaScript string length:
 * CJK lyrics or part names can keep a score far below 8M characters and still push it over.
 * This is the single client-side copy of that limit. Never raise it here; the server decides.
 */
export const LIBRARY_MAX_XML_BYTES = 8 * 1024 * 1024;
const MIB = 1024 * 1024;

export type LibraryXmlFit = { bytes: number; limit: number; fits: boolean };

// Practice settings re-save the same XML many times; avoid recounting an 8 MiB string each time.
let lastChecked: { xml: string; bytes: number } | undefined;

/** Whether this MusicXML can be stored in the durable library, with its exact UTF-8 size. */
export function libraryXmlFit(xml: string): LibraryXmlFit {
  if (lastChecked?.xml !== xml) lastChecked = { xml, bytes: new TextEncoder().encode(xml).byteLength };
  const limit = LIBRARY_MAX_XML_BYTES;
  return { bytes: lastChecked.bytes, limit, fits: lastChecked.bytes <= limit };
}

/** MiB for display. Over-limit sizes round up so a score one byte over never reads as exactly 8. */
export function formatMiB(bytes: number): string {
  const value = (bytes / MIB) * 100;
  const rounded = (bytes > LIBRARY_MAX_XML_BYTES ? Math.ceil(value) : Math.round(value)) / 100;
  return String(Number(rounded.toFixed(2)));
}
