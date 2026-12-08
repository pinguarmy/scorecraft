import { spawn } from 'node:child_process';
import { access, lstat, mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { FlateErrorCode, unzipSync, strFromU8, type UnzipFileFilter } from 'fflate';
import { DOMParser, ParseError, type Document, type Element } from '@xmldom/xmldom';
import os from 'node:os';
import path from 'node:path';
import {
  assembleRecognizedScore,
  openingMeter,
  readingQuality,
  splitPages,
  type MeterRepair,
  type ReadingQuality,
} from '../src/music/score-assembly.js';
import { assertPlainPath } from './job-files.js';
import { engineMessage, isEngineSkipWarning } from './engine-messages.js';
import { isPdfPageRange, type PdfPageRange } from './pdf-pages.js';
import { RESOLUTION_CONSTANT, ResidentAudiveris, SERVICE_CLASS, SERVICE_FLAG } from './resident-engine.js';
export { localizeEngineMessage } from './engine-messages.js';

export type EngineHealth = { available: boolean; name: 'Audiveris'; version?: string; detail?: string };
export type RecognitionSelection =
  { skipFirstPage: true; pageCount?: number; archive?: string } | { pageRange: PdfPageRange };
export interface RecognitionEngine {
  /** How many recognitions may run at once; one when not given. */
  readonly concurrency?: number;
  health(): Promise<EngineHealth>;
  recognize(
    input: string,
    output: string,
    options?: RecognitionSelection,
  ): Promise<{
    file: string;
    warnings: string[];
    skippedPages?: number[];
    pageCount?: number;
    autoSkippedCover?: true;
  }>;
}
/** An Audiveris .omr archive that is missing, unsafe, malformed or unusable for page selection. */
export class RecognitionArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecognitionArchiveError';
  }
}

/** fflate reports a file that is not a ZIP archive with this error code (and the message "invalid zip data"). */
function isInvalidZipData(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === FlateErrorCode.InvalidZipData;
}

function unzipArchive(bytes: Uint8Array, filter: UnzipFileFilter) {
  try {
    return unzipSync(bytes, { filter });
  } catch (error) {
    if (isInvalidZipData(error)) throw new RecognitionArchiveError((error as Error).message);
    throw error;
  }
}

export async function inspectRecognitionArchive(
  file: string,
  includeFirstState = false,
  minPages = 2,
): Promise<{
  pageCount: number;
  remainingComplete: boolean;
  /** One-based pages that Audiveris finished (reached its PAGE step) and did not mark invalid. */
  completePages: number[];
  /** Pages Audiveris marked invalid: it found no staves there, as on a cover or text page. */
  invalidPages: number[];
  /** Pages that have staves but stopped partway, usually because Audiveris failed on that page. */
  unfinishedPages: number[];
  /**
   * For each page break of the book's export, in order, the sheet it falls on. The export of the
   * finished sheets breaks where a sheet starts and where a movement starts within a sheet.
   */
  pageSheets: number[];
  /** For each of those pages, how many systems Audiveris found on it. */
  pageSystems: number[];
  firstInvalidWithoutPage?: boolean;
}> {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 128 * 1024 * 1024)
    throw new RecognitionArchiveError(engineMessage('invalidArchive'));
  const zip = unzipArchive(
    new Uint8Array(await readFile(file)),
    (entry) => entry.name === 'book.xml' && entry.originalSize <= 2 * 1024 * 1024,
  );
  if (!zip['book.xml']) throw new RecognitionArchiveError(engineMessage('missingPageCount'));
  const xml = strFromU8(zip['book.xml']);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new RecognitionArchiveError(engineMessage('unsafeXml'));
  let document: Document;
  try {
    document = new DOMParser().parseFromString(xml, 'text/xml');
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    throw new RecognitionArchiveError(engineMessage('invalidXml'));
  }
  const root = document.documentElement;
  if (!root) throw new RecognitionArchiveError(engineMessage('invalidXml'));
  const sheets = Array.from(root.childNodes).filter(
    (node): node is Element => node.nodeType === 1 && node.nodeName === 'sheet',
  );
  if (
    sheets.length < minPages ||
    sheets.length > 500 ||
    sheets.some((sheet, index) => Number(sheet.getAttribute('number')) !== index + 1)
  )
    throw new RecognitionArchiveError(engineMessage('invalidPageCount'));
  const invalid = (sheet: Element) => sheet.getAttribute('invalid') === 'true';
  const complete = (sheet: Element) =>
    !invalid(sheet) && /\bPAGE\b/.test(sheet.getElementsByTagName('steps')[0]?.textContent ?? '');
  const pages = (keep: (sheet: Element) => boolean) =>
    sheets.flatMap((sheet, index) => (keep(sheet) ? [index + 1] : []));
  const children = (node: Element, name: string) =>
    Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1 && child.nodeName === name);
  const pageSheets: number[] = [];
  const pageSystems: number[] = [];
  sheets.forEach((sheet, index) => {
    if (!complete(sheet)) return;
    const parts = children(sheet, 'page');
    if (!parts.length) {
      pageSheets.push(index + 1);
      pageSystems.push(0);
    }
    parts.forEach((page, k) => {
      if (k === 0 || page.getAttribute('movement-start') === 'true') {
        pageSheets.push(index + 1);
        pageSystems.push(0);
      }
      pageSystems[pageSystems.length - 1] += children(page, 'system').length;
    });
  });
  return {
    pageCount: sheets.length,
    remainingComplete: sheets.slice(1).every(complete),
    completePages: pages(complete),
    invalidPages: pages(invalid),
    unfinishedPages: pages((sheet) => !invalid(sheet) && !complete(sheet)),
    pageSheets,
    pageSystems,
    ...(includeFirstState
      ? {
          firstInvalidWithoutPage:
            sheets[0].getAttribute('invalid') === 'true' &&
            !/\bPAGE\b/.test(sheets[0].getElementsByTagName('steps')[0]?.textContent ?? ''),
        }
      : {}),
  };
}
export type EngineOptions = {
  root: string;
  bin?: string;
  argsPrefix?: readonly string[];
  /** A complete child environment, when provided by the desktop launcher. */
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  /** Diagnostic sink for bundled-engine probes; contains fixed categories, never paths or subprocess output. */
  onProbeFailure?: (diagnostic: { stage: string; exitCode?: number; categories: string[] }) => void;
  timeoutMs?: number;
  probeTimeoutMs?: number;
  /**
   * Keep Audiveris loaded between recognitions. On by default for ScoreCraft's own launchers (the
   * desktop's bundled engine and .tools/audiveris/launch), whose Audiveris has the service patch.
   */
  resident?: boolean;
  /** How many recognitions run at once. Defaults to what the machine has room for with ScoreCraft's own launchers, else one. */
  concurrency?: number;
};

/** Each Audiveris may use up to 2 GB and several cores; leave the rest of the machine free. */
export function recognitionWorkers(): number {
  const gigabytes = os.totalmem() / 2 ** 30;
  return Math.max(1, Math.min(3, Math.floor(gigabytes / 8), Math.floor(os.availableParallelism() / 4)));
}

const PROCESS_CANCELLED = engineMessage('cancelled');

/** Arguments are never passed through a shell. Kill the whole JVM process group on timeout. */
export function runProcess(
  command: string,
  args: string[],
  options: { timeoutMs: number; cwd: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal },
): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error(PROCESS_CANCELLED));
      return;
    }
    const env = options.env ?? process.env;
    const child = spawn(command, args, {
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...env,
        JAVA_TOOL_OPTIONS: `${env.JAVA_TOOL_OPTIONS ?? ''} -Djava.awt.headless=true`.trim(),
      },
    });
    let output = '';
    let termination: string | undefined;
    const append = (data: Buffer) => {
      output = (output + data.toString('utf8')).slice(-32_768);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    function terminate(message: string) {
      if (termination) return;
      termination = message;
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
        // The Windows desktop launcher loads the JVM in its own process, not a child shell.
        else child.kill('SIGKILL');
      } catch {
        /* process may already have exited */
      }
    }
    const timer = setTimeout(
      () => terminate(engineMessage('timeout', Math.round(options.timeoutMs / 1000))),
      options.timeoutMs,
    );
    const abort = () => terminate(PROCESS_CANCELLED);
    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    child.once('error', (error) => {
      cleanup();
      reject(new Error(termination ?? engineMessage('spawn', error.message)));
    });
    child.once('close', (code) => {
      cleanup();
      if (termination) reject(new Error(termination));
      else resolve({ code: code ?? -1, output });
    });
  });
}

export async function findResult(output: string): Promise<string | undefined> {
  const base = await realpath(output);
  let visited = 0;
  const found: string[] = [];
  async function visit(directory: string, depth: number): Promise<void> {
    if (depth > 4) return;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (++visited > 1000) throw new Error(engineMessage('tooManyFiles'));
      const candidate = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await visit(candidate, depth + 1);
      else if (entry.isFile() && /\.(mxl|musicxml|xml)$/i.test(entry.name)) {
        const resolved = await realpath(candidate);
        if (!resolved.startsWith(base + path.sep)) continue;
        const info = await stat(resolved);
        if (info.size > 0 && info.size <= 32 * 1024 * 1024) found.push(resolved);
      }
    }
  }
  await visit(base, 0);
  return found.sort((a, b) => Number(!a.endsWith('.mxl')) - Number(!b.endsWith('.mxl')) || a.localeCompare(b))[0];
}

const MAX_ASSEMBLED_BYTES = 32 * 1024 * 1024;
const BATCH_ARGS = [
  '-batch',
  '-constant',
  'org.audiveris.omr.sig.inter.AbstractTimeInter.optionalTimes=6/4, 7/8, 6/2',
  // Read the pages of a book side by side up to LINKS, and the systems of a page side by side.
  // ScoreCraft's guards patch fixes the two crashes this used to cause.
  '-constant',
  'org.audiveris.omr.sheet.Book.processAllStubsInParallel=true',
  '-constant',
  'org.audiveris.omr.ui.action.AdvancedTopics.processSystemsInParallel=true',
];
/**
 * PDF resolutions for reading an unfinished page again (Audiveris reads at 300). Its failures depend on
 * the exact pixels, so a page that fails at one resolution often passes at another; sharper goes first.
 */
const REREAD_RESOLUTIONS = [400, 250, 200];
/** Each reread is a separate Audiveris run, so bound how many pages one scan retries. */
const MAX_REREAD_PAGES = 8;
/**
 * PDF resolutions at which a weak first reading is read again, side by side. Like a failure, a
 * misreading depends on the exact pixels: on ScoreCraft's benchmark of book-like scans, a page whose
 * rhythm falls apart at 300 DPI often reads cleanly at one of these.
 */
const ALTERNATIVE_RESOLUTIONS = [400, 250];
/** A first reading is weak when fewer than this share of its notes sit in measures that add up. */
const WEAK_READING = 0.95;

/**
 * Audiveris writes one file per movement (`book.mvt1.mxl`, `book.mvt2.mxl`, ...) when it thinks a
 * page starts a new piece, which happens with indented systems in hymn books. Return them in order.
 */
export async function resultFiles(first: string): Promise<string[]> {
  const directory = path.dirname(first);
  const name = path.basename(first);
  const movement = /^(.*)\.mvt([^.]*)\.(mxl|musicxml|xml)$/i.exec(name);
  if (!movement) return [first];
  const found: Array<{ file: string; order: number }> = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const match = /^(.*)\.mvt([^.]*)\.(mxl|musicxml|xml)$/i.exec(entry.name);
    if (!entry.isFile() || !match || match[1] !== movement[1]) continue;
    const info = await stat(path.join(directory, entry.name));
    if (!info.size || info.size > MAX_ASSEMBLED_BYTES) continue;
    const order = Number(match[2]);
    found.push({ file: path.join(directory, entry.name), order: Number.isFinite(order) ? order : Infinity });
  }
  return found.sort((a, b) => a.order - b.order || a.file.localeCompare(b.file)).map((item) => item.file);
}

/** The primary score inside an Audiveris result, as text. */
async function resultXml(file: string): Promise<string> {
  const bytes = new Uint8Array(await readFile(file));
  if (!/\.mxl$/i.test(file)) return strFromU8(bytes);
  let expanded = 0;
  const entries = unzipArchive(bytes, (entry) => {
    expanded += entry.originalSize;
    if (expanded > MAX_ASSEMBLED_BYTES) throw new Error(engineMessage('tooManyFiles'));
    return !entry.name.endsWith('/');
  });
  const container = entries['META-INF/container.xml'];
  const full = container
    ? new DOMParser().parseFromString(strFromU8(container), 'text/xml').getElementsByTagName('rootfile')[0]
    : undefined;
  const target = full?.getAttribute('full-path');
  if (!target || !Object.hasOwn(entries, target)) throw new Error(engineMessage('noExport'));
  return strFromU8(entries[target]);
}

/**
 * Join movements or page runs into one score and merge parts that Audiveris split between systems.
 * Keep the engine's own file when there is nothing to join or the result cannot be assembled.
 */
async function assembleResults(
  files: string[],
  output: string,
): Promise<{ file: string; joinedInto?: number; noMeter?: true; meter?: MeterRepair }> {
  let xml: string[];
  try {
    xml = await Promise.all(files.map(resultXml));
  } catch {
    return { file: files[0] };
  }
  // `<time-modification>` (a tuplet) does not count.
  const meter = (used: string[]) => (used.some((text) => /<time[\s>]/.test(text)) ? {} : { noMeter: true as const });
  try {
    const assembled = assembleRecognizedScore(xml);
    if (files.length === 1 && assembled.partsAfter === assembled.partsBefore && !assembled.meter)
      return { file: files[0], ...meter(xml) };
    if (Buffer.byteLength(assembled.xml) > MAX_ASSEMBLED_BYTES) return { file: files[0], ...meter(xml.slice(0, 1)) };
    const target = path.join(await realpath(output), 'assembled.musicxml');
    await writeFile(target, assembled.xml, { mode: 0o600, flag: 'wx' });
    return {
      file: target,
      ...meter([assembled.xml]),
      ...(assembled.partsAfter < assembled.partsBefore ? { joinedInto: assembled.partsAfter } : {}),
      ...(assembled.meter ? { meter: assembled.meter } : {}),
    };
  } catch {
    return { file: files[0], ...meter(xml.slice(0, 1)) };
  }
}

/** Consecutive pages as [start, end] runs. */
function pageRuns(pages: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const page of pages) {
    const last = runs[runs.length - 1];
    if (last && page === last[1] + 1) last[1] = page;
    else runs.push([page, page]);
  }
  return runs;
}

/** What to tell the user about the time signature of a recognized score. */
function meterWarnings(noMeter: true | undefined, meter: MeterRepair | undefined): string[] {
  if (meter) return [engineMessage(meter.from ? 'meterRepaired' : 'meterInferred', meter.to)];
  return noMeter ? [engineMessage('noMeter')] : [];
}

export function describeAudiverisFailure(output: string, code: number): string {
  const lines = output.split(/\r?\n/);
  const pages: number[] = [];
  for (const line of lines) {
    if (!/No regularly spaced lines found/.test(line)) continue;
    const page = line.match(/\[[^\]]*#(\d+)\]/)?.[1];
    if (page && !pages.includes(Number(page))) pages.push(Number(page));
  }
  if (/No regularly spaced lines found/.test(output)) {
    if (!pages.length) return engineMessage('noStaff');
    return pages.length === 1
      ? engineMessage('noStaffPage', pages[0])
      : engineMessage('noStaffPages', pages.join(', '));
  }
  if (/OutOfMemoryError|Java heap space|GC overhead limit/.test(output)) return engineMessage('memory');
  if (/Could not initialize TessBaseAPI|Failed loading language|Missing support for/.test(output))
    return engineMessage('ocrFailure');
  const root =
    lines.find((line) => /Caused by:/.test(line) && !/ExecutionException/.test(line)) ??
    lines.find((line) => /Error processing stub|Exception occurred/.test(line));
  const page = root?.match(/\[[^\]]*#(\d+)\]/)?.[1];
  if (
    /NullPointerException|IllegalStateException|IllegalArgumentException|Error in reaching step PAGE|Error processing stub/.test(
      output,
    )
  )
    return page ? engineMessage('analysisPage', page) : engineMessage('analysis');
  return engineMessage('recognitionFailed', code);
}

async function failureLog(outputDirectory: string, fallback: string): Promise<string> {
  // Audiveris stdout is bounded to its tail. Read its complete local log so the
  // first failed page is not replaced by the final generic PAGE exception.
  try {
    const base = await realpath(outputDirectory);
    const logs: Array<{ file: string; modified: number }> = [];
    for (const name of await readdir(base)) {
      if (!name.endsWith('.log')) continue;
      const file = path.join(base, name);
      const info = await lstat(file);
      if (!info.isFile() || info.isSymbolicLink() || info.size > 8 * 1024 * 1024) continue;
      const actual = await realpath(file);
      if (!actual.startsWith(base + path.sep)) continue;
      logs.push({ file: actual, modified: info.mtimeMs });
    }
    logs.sort((a, b) => b.modified - a.modified);
    if (logs[0]) return `${await readFile(logs[0].file, 'utf8')}\n${fallback}`;
  } catch {
    /* Fall back to captured process output without leaking filesystem errors. */
  }
  return fallback;
}

export function createAudiverisEngine(options: EngineOptions): RecognitionEngine {
  const bin = options.bin ?? process.env.AUDIVERIS_BIN ?? path.join(options.root, '.tools/audiveris/launch');
  const prefix = options.argsPrefix ?? [];
  const { root: cwd, env, signal } = options;
  const runOnce = (args: string[], timeoutMs: number) =>
    runProcess(bin, [...prefix, ...args], { cwd, env, signal, timeoutMs });
  const own = options.argsPrefix ? prefix.at(-1) === 'Audiveris' : !options.bin && !process.env.AUDIVERIS_BIN;
  const concurrency = options.concurrency ?? (own ? recognitionWorkers() : 1);
  // One loaded Audiveris per recognition that may run at once, started when first needed.
  const services =
    (options.resident ?? own)
      ? Array.from(
          { length: concurrency },
          () =>
            new ResidentAudiveris({
              command: bin,
              // The bundled engine names Audiveris's main class last; the launcher script takes a flag.
              args: options.argsPrefix
                ? [...prefix.slice(0, -1), SERVICE_CLASS, ...BATCH_ARGS]
                : [...prefix, SERVICE_FLAG, ...BATCH_ARGS],
              cwd,
              env,
            }),
        )
      : [];
  signal?.addEventListener('abort', () => services.forEach((service) => service.close()), { once: true });
  // Requests that find every loaded service busy wait here for the first one to finish.
  const waiting: Array<() => void> = [];
  signal?.addEventListener('abort', () => waiting.splice(0).forEach((wake) => wake()), { once: true });
  /** Recognize in the first free loaded service when it can take the request, otherwise in a separate run. */
  const invoke = async (args: string[], timeoutMs: number) => {
    if (!services.length) return runOnce(args, timeoutMs);
    let service = services.find((candidate) => !candidate.busy);
    while (!service) {
      await new Promise<void>((wake) => waiting.push(wake));
      if (signal?.aborted) throw new Error(PROCESS_CANCELLED);
      service = services.find((candidate) => !candidate.busy);
    }
    let result: Awaited<ReturnType<typeof runOnce>> | undefined;
    try {
      result = await service.run(args, timeoutMs, signal);
    } finally {
      waiting.shift()?.();
    }
    return result ?? runOnce(args, timeoutMs);
  };
  let cached: EngineHealth | undefined;
  let checkedAt = 0;
  let checking: Promise<EngineHealth> | undefined;
  async function probe(): Promise<EngineHealth> {
    let stage = 'executable';
    let lastResult: Awaited<ReturnType<typeof runOnce>> | undefined;
    const runs = new Map<string, ReturnType<typeof runOnce>>();
    const runProbe = async (flag: string) => {
      stage = flag;
      lastResult = undefined;
      return (lastResult = await runs.get(flag)!);
    };
    try {
      // A bare AUDIVERIS_BIN may resolve through PATH; absolute paths must be executable.
      if (path.isAbsolute(bin)) await access(bin, constants.X_OK);
      // Each check starts Java on its own; run them side by side and read them in order.
      for (const flag of ['-help', '-batch', '-version']) {
        const run = runOnce([flag], options.probeTimeoutMs ?? 30_000);
        run.catch(() => undefined);
        runs.set(flag, run);
      }
      const result = await runProbe('-help');
      if (result.code !== 0 || !/Audiveris/i.test(result.output))
        throw new Error(engineMessage('helpFailed', result.code));
      const languages = await runProbe('-batch');
      if (languages.code !== 0 || !/Installed OCR languages:[^\r\n]*\beng\b/.test(languages.output))
        throw new Error(engineMessage('missingModel'));
      const versionResult = await runProbe('-version');
      if (prefix.length && versionResult.code !== 0) throw new Error(engineMessage('missingVersion'));
      const version =
        versionResult.output.match(/Version:\s*v?(\d+\.\d+(?:\.\d+)?)/i)?.[1] ??
        versionResult.output.match(/Audiveris\s+(?:version\s+)?v?(\d+\.\d+(?:\.\d+)?)/i)?.[1];
      return {
        available: true,
        name: 'Audiveris',
        ...(version ? { version } : {}),
        detail: engineMessage(prefix.length ? 'bundledReady' : 'localReady'),
      };
    } catch (error) {
      if (options.onProbeFailure && !signal?.aborted) {
        const output = lastResult?.output ?? '';
        const reason = error instanceof Error ? error.message : '';
        const categories = [
          [
            'java-home',
            /could not find java\.dll|could not find java se runtime environment|could not open.*jvm\.cfg/i,
          ],
          ['vm-boot', /error occurred during initialization of vm|could not create the java virtual machine/i],
          ['launcher', /scorecraft-omr:|command line encoding conversion failure/i],
          ['main-class', /could not find or load main class|classnotfoundexception/i],
          ['native-library', /unsatisfiedlinkerror|could not load.*(?:dll|dylib|\.so)/i],
          ['ocr-model', /could not initialize TessBaseAPI|failed loading language|tessdata|no OCR languages/i],
        ] as const;
        const matches = categories.filter(([, pattern]) => pattern.test(output)).map(([name]) => name);
        options.onProbeFailure({
          stage,
          ...(lastResult ? { exitCode: lastResult.code } : {}),
          categories: matches.length
            ? matches
            : [
                stage === 'executable'
                  ? 'inaccessible'
                  : reason.startsWith('Audiveris timed out')
                    ? 'timeout'
                    : lastResult
                      ? 'unexpected-output'
                      : 'spawn',
              ],
        });
      }
      return {
        available: false,
        name: 'Audiveris',
        detail: prefix.length
          ? engineMessage('bundledUnavailable')
          : [engineMessage('unavailable'), error instanceof Error ? error.message : ''].filter(Boolean).join(' '),
      };
    }
  }
  /**
   * When one page makes Audiveris abandon the whole book, keep every page that can be saved (all of
   * them when only the book's last steps failed):
   * export the pages it finished from its archive, one run of consecutive pages at a time (it cannot
   * export non-consecutive pages as one score), and read each page of a PDF that stopped partway
   * again on its own at other resolutions, which often avoids the Audiveris error. Then join the
   * pieces in page order. Returns undefined when no page can be recovered.
   */
  async function recoverCompletePages(input: string, output: string) {
    const base = await realpath(output);
    const archive = path.join(base, `${path.basename(input, path.extname(input))}.omr`);
    let state: Awaited<ReturnType<typeof inspectRecognitionArchive>>;
    try {
      await assertPlainPath(base, archive);
      state = await inspectRecognitionArchive(archive, false, 1);
    } catch {
      return undefined;
    }
    const retry = /\.pdf$/i.test(input) ? state.unfinishedPages.slice(0, MAX_REREAD_PAGES) : [];
    if (!state.completePages.length && !retry.length) return undefined;
    const timeout = options.timeoutMs ?? 5 * 60_000;
    const freshDirectory = async (name: string) => {
      const directory = path.join(base, name);
      try {
        await assertPlainPath(base, directory);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      await mkdir(directory, { mode: 0o700 });
      return directory;
    };
    const pieces: Array<{ page: number; files: string[] }> = [];
    const kept = new Set<number>();
    for (const [start, end] of pageRuns(state.completePages)) {
      const directory = await freshDirectory(`pages-${start}-${end}`);
      // Audiveris writes into the archive it opens; give it a disposable copy.
      const copy = path.join(directory, 'recovery.omr');
      await writeFile(copy, await readFile(archive), { mode: 0o600, flag: 'wx' });
      const sheets = start === end ? String(start) : `${start}-${end}`;
      const run = await invoke(
        [...BATCH_ARGS, '-sheets', sheets, '-export', '-output', directory, '--', copy],
        timeout,
      );
      const exported = run.code === 0 ? await findResult(directory) : undefined;
      if (!exported) continue;
      pieces.push({ page: start, files: await resultFiles(exported) });
      for (let page = start; page <= end; page++) kept.add(page);
    }
    const reread: number[] = [];
    for (const page of retry) {
      for (const dpi of REREAD_RESOLUTIONS) {
        const directory = await freshDirectory(`page-${page}-${dpi}dpi`);
        const resolution = `org.audiveris.omr.image.ImageLoading.pdfResolution=${dpi}`;
        const run = await invoke(
          [
            ...BATCH_ARGS,
            '-constant',
            resolution,
            '-sheets',
            String(page),
            '-transcribe',
            '-export',
            '-output',
            directory,
            '--',
            input,
          ],
          timeout,
        );
        const exported = run.code === 0 ? await findResult(directory) : undefined;
        if (!exported) continue;
        pieces.push({ page, files: await resultFiles(exported) });
        kept.add(page);
        reread.push(page);
        break;
      }
    }
    if (!pieces.length) return undefined;
    pieces.sort((a, b) => a.page - b.page);
    const { file, joinedInto, noMeter, meter } = await assembleResults(
      pieces.flatMap((piece) => piece.files),
      base,
    );
    const leftOut = Array.from({ length: state.pageCount }, (_, index) => index + 1).filter(
      (page) => !kept.has(page) && !state.invalidPages.includes(page),
    );
    const noStaves = state.invalidPages;
    const warnings: string[] = [];
    if (leftOut.length)
      warnings.push(
        leftOut.length === 1
          ? engineMessage('pageLeftOut', leftOut[0])
          : engineMessage('pagesLeftOut', leftOut.join(', ')),
      );
    if (reread.length)
      warnings.push(
        reread.length === 1 ? engineMessage('pageReread', reread[0]) : engineMessage('pagesReread', reread.join(', ')),
      );
    if (noStaves.length)
      warnings.push(
        noStaves.length === 1
          ? engineMessage('pageNoStaves', noStaves[0])
          : engineMessage('pagesNoStaves', noStaves.join(', ')),
      );
    warnings.push(engineMessage('proofread'));
    if (joinedInto) warnings.push(engineMessage('partsJoined', joinedInto));
    warnings.push(...meterWarnings(noMeter, meter));
    return { file, warnings, pageCount: state.pageCount };
  }

  /**
   * How to measure a page: whether it starts a movement (its first measure may be a pickup) or ends
   * one (its last measure may be cut short), and the time signature in force where it starts.
   */
  type Bounds = { opening: boolean; closing: boolean; meter?: number };
  type Reading = {
    pages: string[];
    quality: ReadingQuality[];
    bounds: Bounds[];
    joined: boolean;
    meter?: MeterRepair;
  };

  /**
   * A recognition's result files as one score cut into pages, with the quality of each page. A
   * reading of some sheets again starts and ends where the first reading's pages `again` do: it
   * may lack the time signature in force there, and its first measure is a pickup only if theirs is.
   */
  async function readingOf(files: string[], again?: { start: Bounds; end: Bounds }): Promise<Reading | undefined> {
    try {
      const assembled = assembleRecognizedScore(await Promise.all(files.map(resultXml)), {
        repairMeter: !again,
      });
      if (Buffer.byteLength(assembled.xml) > MAX_ASSEMBLED_BYTES) return undefined;
      // A movement starts a page of its own, as it does in the book (inspectRecognitionArchive).
      const pages = splitPages(assembled.xml, assembled.starts);
      let start = 0;
      let meter = again?.start.meter;
      const bounds = pages.map((page, index): Bounds => {
        const opening = again && index === 0 ? again.start.opening : assembled.starts.includes(start);
        start += page.slice(0, page.indexOf('</part>')).match(/<measure[\s>]/g)?.length ?? 0;
        const last = index === pages.length - 1;
        const closing = again && last ? again.end.closing : last || assembled.starts.includes(start);
        meter = openingMeter(page) ?? meter;
        return { opening, closing, meter };
      });
      return {
        pages,
        quality: pages.map((page, index) => readingQuality(page, bounds[index])),
        bounds,
        joined: assembled.partsAfter < assembled.partsBefore,
        ...(assembled.meter ? { meter: assembled.meter } : {}),
      };
    } catch {
      return undefined;
    }
  }

  /**
   * From the book Audiveris saved with a reading in `directory`: the sheets it finished and, when
   * the book has as many page breaks as the reading has pages, the sheet of each page and the
   * systems on it.
   */
  async function layoutOf(input: string, base: string, directory: string, pageCount: number) {
    const archive = path.join(directory, `${path.basename(input, path.extname(input))}.omr`);
    try {
      await assertPlainPath(base, archive);
      const { completePages, pageSheets, pageSystems } = await inspectRecognitionArchive(archive, false, 1);
      return {
        complete: completePages,
        ...(pageSheets.length === pageCount ? { sheets: pageSheets, systems: pageSystems } : {}),
      };
    } catch {
      return undefined;
    }
  }

  /**
   * When many notes of a PDF's first reading sit in measures that do not add up to their time
   * signature, read the weak sheets again at ALTERNATIVE_RESOLUTIONS, side by side, and keep the
   * reading with the most notes in measures that add up (readingQuality): page by page where the
   * pages line up, otherwise for the sheets read again as a whole. Sheets whose pages already add
   * up are not read again. When the pages cannot be matched to the PDF's sheets, the whole PDF is
   * read again. Returns undefined to keep the first reading as it is.
   */
  async function readAgain(input: string, output: string, shared: string[], files: string[]) {
    const first = await readingOf(files);
    if (!first) return undefined;
    const total = (qualities: ReadingQuality[]) =>
      qualities.reduce(
        (sum, quality) => ({ notes: sum.notes + quality.notes, fittingNotes: sum.fittingNotes + quality.fittingNotes }),
        { notes: 0, fittingNotes: 0 },
      );
    const weak = ({ notes, fittingNotes }: ReadingQuality) => !notes || fittingNotes < WEAK_READING * notes;
    const whole = total(first.quality);
    if (!weak(whole)) return undefined;
    // Notes in measures that do not add up earn a quarter: most of them are still read right, and
    // a reading that loses notes must not win just because what is left adds up.
    const score = ({ notes, fittingNotes }: ReadingQuality) => fittingNotes + (notes - fittingNotes) / 4;
    const base = await realpath(output);
    const pageCount = first.pages.length;
    const layout = whole.notes ? await layoutOf(input, base, base, pageCount) : undefined;
    const sheets = layout?.sheets;
    // Spans of pages read again in one go: the pages of each run of consecutive weak sheets (a
    // sheet may hold several pages, one per movement), or all pages when they cannot be matched
    // to sheets and the whole PDF is read again.
    const weakSheets = sheets
      ? [...new Set(first.quality.flatMap((quality, page) => (quality.notes && weak(quality) ? [sheets[page]] : [])))]
      : [];
    const spans = sheets
      ? pageRuns(weakSheets).map(([from, to]) =>
          first.pages.flatMap((_, page) => (sheets[page] >= from && sheets[page] <= to ? [page] : [])),
        )
      : [first.pages.map((_, page) => page)];
    const withoutSheets = shared.filter((arg, index) => arg !== '-sheets' && shared[index - 1] !== '-sheets');
    const timeout = options.timeoutMs ?? 5 * 60_000;
    const readAt = async (dpi: number, span: number[]) => {
      const range = sheets && [sheets[span[0]], sheets[span.at(-1)!]];
      const directory = path.join(base, range ? `reading-${dpi}dpi-sheets-${range.join('-')}` : `reading-${dpi}dpi`);
      try {
        await mkdir(directory, { mode: 0o700 });
        await assertPlainPath(base, directory);
        // A run that stops partway may still export the pages it finished.
        await invoke(
          [
            ...(range
              ? [...withoutSheets, '-sheets', range[0] === range[1] ? `${range[0]}` : range.join('-')]
              : shared),
            '-constant',
            `${RESOLUTION_CONSTANT}=${dpi}`,
            '-transcribe',
            '-export',
            '-output',
            directory,
            '--',
            input,
          ],
          timeout,
        );
        const exported = await findResult(directory);
        if (!exported) return undefined;
        const files = await resultFiles(exported);
        if (!range) {
          // The whole PDF again: it lines up page by page when it found as many pages.
          const reading = await readingOf(files);
          if (!reading) return undefined;
          const aligned = reading.pages.length === pageCount;
          return { span, reading, whole: true, usable: span.map(() => aligned), quality: reading.quality };
        }
        const reading = await readingOf(files, { start: first.bounds[span[0]], end: first.bounds[span.at(-1)!] });
        if (!reading) return undefined;
        const again = await layoutOf(input, base, directory, reading.pages.length);
        // It stands in for the span as a whole when it finished every sheet of it.
        const whole = Boolean(
          again && sheets.slice(span[0], span.at(-1)! + 1).every((sheet) => again.complete.includes(sheet)),
        );
        // Its pages line up with the first reading's only when they fall on the same sheets: a
        // movement found in another place shifts every page after it. Where a sheet holds several
        // pages, a page starts in the same place when the pages before it on its sheet hold as
        // many systems as the first reading's, and ends there too when it does, or ends the sheet.
        const placed = again?.sheets;
        const aligned =
          placed !== undefined &&
          placed.length === span.length &&
          span.every((page, index) => placed[index] === sheets[page]);
        const fits = (index: number) => again?.systems?.[index] === layout!.systems![span[index]];
        const sameSheet = (k: number, index: number) => placed![k] === placed![index];
        const usable = span.map(
          (_, index) =>
            aligned &&
            span.every((__, k) => k >= index || !sameSheet(k, index) || fits(k)) &&
            (fits(index) || index === span.length - 1 || !sameSheet(index + 1, index)),
        );
        // A page that lines up is measured as the first reading's page it would replace.
        const quality = aligned
          ? reading.pages.map((page, index) => readingQuality(page, first.bounds[span[index]]))
          : reading.quality;
        return { span, reading, whole, usable, quality };
      } catch (error) {
        if (signal?.aborted) throw error;
        return undefined;
      }
    };
    const alternatives = (
      await Promise.all(spans.flatMap((span) => ALTERNATIVE_RESOLUTIONS.map((dpi) => readAt(dpi, span))))
    ).filter((alternative) => alternative !== undefined);
    // Ties keep the earlier choice, so the first reading wins unless another is better.
    type Pick = { reading: Reading; page: number; quality: ReadingQuality };
    const best = <T>(items: T[], value: (item: T) => number) =>
      items.reduce((kept, item) => (value(item) > value(kept) ? item : kept));
    const sum = (picks: Pick[]) => picks.reduce((total, pick) => total + score(pick.quality), 0);
    const kept = (page: number): Pick => ({ reading: first, page, quality: first.quality[page] });
    const chosen: Pick[] = [];
    let next = 0;
    for (const span of spans) {
      while (next < span[0]) chosen.push(kept(next++));
      const options = alternatives.filter((alternative) => alternative.span === span);
      let picks = span.map((page, index) =>
        best(
          [
            kept(page),
            ...options
              .filter((option) => option.usable[index])
              .map((option) => ({ reading: option.reading, page: index, quality: option.quality[index] })),
          ],
          (pick) => score(pick.quality),
        ),
      );
      for (const option of options.filter((candidate) => candidate.whole)) {
        const all = option.reading.pages.map((_, page) => ({
          reading: option.reading,
          page,
          quality: option.reading.quality[page],
        }));
        if (sum(all) > sum(picks)) picks = all;
      }
      chosen.push(...picks);
      next = span.at(-1)! + 1;
    }
    while (next < pageCount) chosen.push(kept(next++));
    if (chosen.every(({ reading }) => reading === first)) return undefined;
    let assembled: ReturnType<typeof assembleRecognizedScore>;
    try {
      assembled = assembleRecognizedScore(
        chosen.map(({ reading, page }) => reading.pages[page]),
        { pages: true },
      );
    } catch {
      return undefined;
    }
    if (Buffer.byteLength(assembled.xml) > MAX_ASSEMBLED_BYTES) return undefined;
    const target = path.join(base, 'assembled.musicxml');
    await writeFile(target, assembled.xml, { mode: 0o600, flag: 'wx' });
    const used = chosen.map(({ reading }) => reading);
    const meter = used.find((reading) => reading.meter)?.meter ?? assembled.meter;
    return {
      file: target,
      ...(used.some((reading) => reading.joined) ? { joinedInto: assembled.partsAfter } : {}),
      ...(/<time[\s>]/.test(assembled.xml) ? {} : { noMeter: true as const }),
      ...(meter ? { meter } : {}),
    };
  }

  const engine: RecognitionEngine = {
    concurrency,
    async health() {
      if (cached && Date.now() - checkedAt < 10_000) return cached;
      checking ??= probe()
        .then((value) => {
          cached = value;
          checkedAt = Date.now();
          // Load Audiveris now so the first recognition does not wait for it.
          if (value.available) services[0]?.warm();
          return value;
        })
        .finally(() => {
          checking = undefined;
        });
      return checking;
    },
    async recognize(input, output, selection) {
      await mkdir(output, { recursive: true, mode: 0o700 });
      const args = [...BATCH_ARGS];
      const cover = selection && 'skipFirstPage' in selection ? selection : undefined;
      const range = selection && 'pageRange' in selection ? selection.pageRange : undefined;
      if (cover) {
        if (!Number.isInteger(cover.pageCount) || cover.pageCount! < 2 || cover.pageCount! > 500)
          throw new Error(engineMessage('skipUnsafe'));
        args.push('-sheets', `2-${cover.pageCount}`);
      } else if (range) {
        if (!isPdfPageRange(range)) throw new Error(engineMessage('rangeUnsafe'));
        args.push('-sheets', range.start === range.end ? String(range.start) : `${range.start}-${range.end}`);
      }
      let archiveInput: string | undefined;
      if (cover?.archive) {
        // Audiveris saves .omr and its export next to the input archive despite
        // -output. Keep its disposable copy INSIDE the result directory.
        await inspectRecognitionArchive(cover.archive);
        archiveInput = path.join(output, 'recovery.omr');
        await writeFile(archiveInput, await readFile(cover.archive), { mode: 0o600, flag: 'wx' });
      }
      // What a second reading at another resolution shares with this one.
      const shared = [...args];
      if (!archiveInput) args.push('-transcribe');
      args.push('-export', '-output', output, '--', archiveInput ?? input);
      const result = await invoke(args, options.timeoutMs ?? 5 * 60_000);
      if (result.code !== 0) {
        const diagnostic = await failureLog(output, result.output);
        const firstFailure = diagnostic
          .split(/\r?\n/)
          .find((line) => /Error processing stub|Exception occurred|Caused by:|OutOfMemoryError/.test(line));
        if (
          !selection &&
          firstFailure &&
          /\[[^\]]*#1\]/.test(firstFailure) &&
          /No regularly spaced lines found|StepException: Sheet removed/.test(firstFailure)
        ) {
          let archiveState: Awaited<ReturnType<typeof inspectRecognitionArchive>> | undefined;
          const base = await realpath(output);
          const archive = path.join(base, `${path.basename(input, path.extname(input))}.omr`);
          try {
            await assertPlainPath(base, archive);
            archiveState = await inspectRecognitionArchive(archive, true);
          } catch {
            /* Unsafe/missing/incomplete archive is not an automatic recovery candidate. */
          }
          if (archiveState?.firstInvalidWithoutPage && archiveState.remainingComplete) {
            const recoveryOutput = path.join(base, 'autocover');
            // Reject pre-existing symlink ancestors before making disposable output.
            try {
              await assertPlainPath(await realpath(output), recoveryOutput);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
            const recovered = await engine.recognize(input, recoveryOutput, {
              skipFirstPage: true,
              pageCount: archiveState.pageCount,
              archive,
            });
            const warning = engineMessage('autoSkip', archiveState.pageCount);
            return {
              ...recovered,
              warnings: [warning, ...recovered.warnings.filter((item) => !isEngineSkipWarning(item))],
              skippedPages: [1],
              pageCount: archiveState.pageCount,
              autoSkippedCover: true,
            };
          }
        }
        if (!selection) {
          const recovered = await recoverCompletePages(input, output);
          if (recovered) return recovered;
        }
        throw new Error(describeAudiverisFailure(diagnostic, result.code));
      }
      const first = await findResult(output);
      if (!first) throw new Error(engineMessage('noExport'));
      const files = await resultFiles(first);
      const again = !archiveInput && /\.pdf$/i.test(input) ? await readAgain(input, output, shared, files) : undefined;
      const { file, joinedInto, noMeter, meter } = again ?? (await assembleResults(files, output));
      const warnings = [engineMessage('proofread')];
      if (again) warnings.push(engineMessage('readAgain'));
      if (joinedInto) warnings.push(engineMessage('partsJoined', joinedInto));
      warnings.push(...meterWarnings(noMeter, meter));
      if (cover) warnings.unshift(engineMessage('manualSkip', cover.pageCount!));
      const diagnostic = await failureLog(output, result.output);
      if (/Missing support for|Could not initialize TessBaseAPI|Failed loading language/.test(diagnostic))
        warnings.push(engineMessage('ocrWarning'));
      if (/Error visiting MetronomeInter|No beat unit in metronome line/.test(diagnostic))
        warnings.push(engineMessage('tempoWarning'));
      else if (/Error visiting|Error processing stub|NullPointerException/.test(diagnostic))
        warnings.push(engineMessage('exportWarning'));
      return { file, warnings };
    },
  };
  return engine;
}
