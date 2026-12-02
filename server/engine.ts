import { spawn } from 'node:child_process';
import { access, lstat, mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { FlateErrorCode, unzipSync, strFromU8, type UnzipFileFilter } from 'fflate';
import { DOMParser, ParseError, type Document, type Element } from '@xmldom/xmldom';
import path from 'node:path';
import { assertPlainPath } from './job-files.js';
import { engineMessage, isEngineSkipWarning } from './engine-messages.js';
import { isPdfPageRange, type PdfPageRange } from './pdf-pages.js';
export { localizeEngineMessage } from './engine-messages.js';

export type EngineHealth = { available: boolean; name: 'Audiveris'; version?: string; detail?: string };
export type RecognitionSelection =
  { skipFirstPage: true; pageCount?: number; archive?: string } | { pageRange: PdfPageRange };
export interface RecognitionEngine {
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
): Promise<{ pageCount: number; remainingComplete: boolean; firstInvalidWithoutPage?: boolean }> {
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
    sheets.length < 2 ||
    sheets.length > 500 ||
    sheets.some((sheet, index) => Number(sheet.getAttribute('number')) !== index + 1)
  )
    throw new RecognitionArchiveError(engineMessage('invalidPageCount'));
  return {
    pageCount: sheets.length,
    remainingComplete: sheets
      .slice(1)
      .every(
        (sheet) =>
          sheet.getAttribute('invalid') !== 'true' &&
          /\bPAGE\b/.test(sheet.getElementsByTagName('steps')[0]?.textContent ?? ''),
      ),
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
};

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
  const invoke = (args: string[], timeoutMs: number) =>
    runProcess(bin, [...prefix, ...args], { cwd, env, signal, timeoutMs });
  let cached: EngineHealth | undefined;
  let checkedAt = 0;
  let checking: Promise<EngineHealth> | undefined;
  async function probe(): Promise<EngineHealth> {
    let stage = 'executable';
    let lastResult: Awaited<ReturnType<typeof invoke>> | undefined;
    const runProbe = async (flag: string) => {
      stage = flag;
      lastResult = undefined;
      return (lastResult = await invoke([flag], options.probeTimeoutMs ?? 30_000));
    };
    try {
      // A bare AUDIVERIS_BIN may resolve through PATH; absolute paths must be executable.
      if (path.isAbsolute(bin)) await access(bin, constants.X_OK);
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
  const engine: RecognitionEngine = {
    async health() {
      if (cached && Date.now() - checkedAt < 10_000) return cached;
      checking ??= probe()
        .then((value) => {
          cached = value;
          checkedAt = Date.now();
          return value;
        })
        .finally(() => {
          checking = undefined;
        });
      return checking;
    },
    async recognize(input, output, selection) {
      await mkdir(output, { recursive: true, mode: 0o700 });
      const args = ['-batch', '-constant', 'org.audiveris.omr.sig.inter.AbstractTimeInter.optionalTimes=6/4, 7/8, 6/2'];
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
      } else args.push('-transcribe');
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
          /No regularly spaced lines found/.test(firstFailure)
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
        throw new Error(describeAudiverisFailure(diagnostic, result.code));
      }
      const file = await findResult(output);
      if (!file) throw new Error(engineMessage('noExport'));
      const warnings = [engineMessage('proofread')];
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
