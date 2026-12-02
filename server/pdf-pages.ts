import { PDFDocument } from 'pdf-lib';

export type PdfPageRange = { start: number; end: number };

export function isPdfPageRange(value: unknown): value is PdfPageRange {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) return false;
  const { start, end } = value as PdfPageRange;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 1 && end >= start;
}

/** Read the page tree of the retained PDF, even when recognition made no OMR archive. */
export async function pdfPageCount(bytes: Uint8Array): Promise<number | undefined> {
  try {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    const count = pdf.getPageCount();
    return Number.isSafeInteger(count) && count > 0 ? count : undefined;
  } catch {
    // A damaged or encrypted PDF cannot provide trustworthy bounds for this retry.
    return undefined;
  }
}
