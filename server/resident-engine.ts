import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { engineMessage } from './engine-messages.js';

/** Main class of the service added by ScoreCraft's Audiveris patch (desktop/patches). */
export const SERVICE_CLASS = 'org.audiveris.omr.ScoreCraftService';
/** Flag the ScoreCraft launcher script turns into SERVICE_CLASS (scripts/setup-audiveris.mjs). */
export const SERVICE_FLAG = '--scorecraft-service';

const READY = '@@scorecraft-ready';
const DONE = /^@@scorecraft-done (\d+) (\d+)$/;
const OUTPUT_LIMIT = 32_768;

export type ResidentOptions = {
  command: string;
  /** The service's whole command line: launcher arguments, service selector and shared batch arguments. */
  args: readonly string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Stop the service after this long without work, to give its memory back. */
  idleMs?: number;
  /** Start a fresh service after this many recognitions. */
  maxRequests?: number;
  startupTimeoutMs?: number;
  /** After a failed start, run recognitions separately for this long before trying again. */
  retryAfterMs?: number;
};

/** The one constant a request may set for itself: ScoreCraftService renders each request's PDF at its own resolution. */
export const RESOLUTION_CONSTANT = 'org.audiveris.omr.image.ImageLoading.pdfResolution';

/** The `-constant` values of a command line that the service fixes at startup, in a comparable form. */
const constants = (args: readonly string[]) =>
  args
    .filter((arg, index) => args[index - 1] === '-constant' && !arg.startsWith(`${RESOLUTION_CONSTANT}=`))
    .sort()
    .join('\n');

type Request = {
  id: number;
  output: string;
  settle: (result: { code: number; output: string } | Error) => void;
};

/**
 * One Audiveris process that stays loaded between recognitions (ScoreCraftService). Starting Java
 * and loading Audiveris, its fonts, OCR and classifier takes several seconds on every separate run,
 * and a warm JVM also runs the recognition itself faster.
 *
 * Requests run one at a time. `run` resolves to the exit code and output a separate run would
 * have given, or to undefined when the service cannot take the request: it did not start, the
 * arguments cannot be sent on one line, or they carry constants of their own (other than the PDF
 * resolution, or an older service that does not take that either). The caller then runs Audiveris
 * separately.
 */
export class ResidentAudiveris {
  private child?: ChildProcessWithoutNullStreams;
  private starting?: Promise<boolean>;
  private current?: Request;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private served = 0;
  private nextId = 0;
  private idleTimer?: NodeJS.Timeout;
  private unavailableUntil = 0;
  private closed = false;
  private readonly options: ResidentOptions;

  constructor(options: ResidentOptions) {
    this.options = options;
  }

  /** Start the service ahead of the first recognition. */
  warm(): void {
    if (this.closed || this.child || Date.now() < this.unavailableUntil) return;
    void this.start();
  }

  /** Whether a request is running or waiting. */
  get busy(): boolean {
    return this.waiting > 0;
  }

  run(
    args: readonly string[],
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<{ code: number; output: string } | undefined> {
    this.waiting++;
    const next = this.queue
      .then(() => this.runNow(args, timeoutMs, signal))
      .finally(() => {
        this.waiting--;
      });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Stop the service; later requests return undefined. */
  close(): void {
    this.closed = true;
    this.stop();
  }

  private async runNow(
    args: readonly string[],
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<{ code: number; output: string } | undefined> {
    if (signal?.aborted) throw new Error(engineMessage('cancelled'));
    // A request is one tab-separated line; Java's readLine also ends a line at a carriage return.
    if (args.some((arg) => /[\t\r\n]/.test(arg))) return undefined;
    // Constants are read once when Audiveris starts, so a request cannot change them.
    if (constants(args) !== constants(this.options.args)) return undefined;
    if (this.closed || Date.now() < this.unavailableUntil) return undefined;
    clearTimeout(this.idleTimer);
    if (!(await this.start())) return undefined;
    clearTimeout(this.idleTimer);
    const child = this.child!;
    const id = ++this.nextId;
    this.served++;
    const result = await new Promise<{ code: number; output: string } | Error>((resolve) => {
      const timer = setTimeout(() => fail(engineMessage('timeout', Math.round(timeoutMs / 1000))), timeoutMs);
      const abort = () => fail(engineMessage('cancelled'));
      const settle = (value: { code: number; output: string } | Error) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        this.current = undefined;
        resolve(value);
      };
      // Audiveris cannot be interrupted halfway: stop the whole process and start afresh next time.
      const fail = (message: string) => {
        settle(new Error(message));
        this.stop();
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.current = { id, output: '', settle };
      this.hold(true);
      child.stdin.write(`${[String(id), ...args].join('\t')}\n`);
    });
    this.hold(false);
    if (result instanceof Error) throw result;
    // 2: a request Audiveris could not read; 3: constants that differ. Run those separately.
    if (result.code === 2 || result.code === 3) return undefined;
    // A failure may leave Audiveris in a bad state, and old services are renewed now and then.
    if (result.code !== 0 || this.served >= (this.options.maxRequests ?? 40)) this.stop();
    else this.idle();
    return result;
  }

  private start(): Promise<boolean> {
    if (this.child && !this.starting) return Promise.resolve(true);
    this.starting ??= new Promise<boolean>((resolve) => {
      const env = this.options.env ?? process.env;
      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(this.options.command, [...this.options.args], {
          cwd: this.options.cwd,
          shell: false,
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...env,
            JAVA_TOOL_OPTIONS: `${env.JAVA_TOOL_OPTIONS ?? ''} -Djava.awt.headless=true`.trim(),
          },
        });
      } catch {
        this.unavailable();
        resolve(false);
        return;
      }
      this.child = child;
      this.served = 0;
      let ready = false;
      let partial = '';
      const startup = setTimeout(() => {
        this.stop();
        finishStart(false);
      }, this.options.startupTimeoutMs ?? 90_000);
      const finishStart = (ok: boolean) => {
        clearTimeout(startup);
        if (ok) this.idle();
        else this.unavailable();
        this.starting = undefined;
        resolve(ok);
      };
      const append = (text: string) => {
        if (this.current) this.current.output = (this.current.output + text).slice(-OUTPUT_LIMIT);
      };
      child.stdout.on('data', (data: Buffer) => {
        const lines = (partial + data.toString('utf8')).split('\n');
        partial = lines.pop()!;
        for (const raw of lines) {
          const line = raw.replace(/\r$/, '');
          const done = line.match(DONE);
          if (!ready && line === READY) {
            ready = true;
            this.hold(false);
            finishStart(true);
          } else if (done && this.current && Number(done[1]) === this.current.id) {
            this.current.settle({ code: Number(done[2]), output: this.current.output });
          } else append(`${raw}\n`);
        }
      });
      child.stderr.on('data', (data: Buffer) => append(data.toString('utf8')));
      child.stdin.on('error', () => {
        /* The exit handler reports a service that went away. */
      });
      child.once('error', () => {
        if (this.child === child) this.child = undefined;
        if (!ready) finishStart(false);
        this.current?.settle({ code: -1, output: this.current.output });
      });
      child.once('exit', (code) => {
        if (this.child === child) this.child = undefined;
        if (!ready) finishStart(false);
        // Like a separate run that crashed: the caller sees its exit status and output.
        this.current?.settle({ code: code ?? -1, output: this.current.output });
      });
      this.hold(true);
    });
    return this.starting;
  }

  /** Keep Node running while the service starts or works, but not while it waits for work. */
  private hold(active: boolean) {
    const child = this.child;
    if (!child) return;
    // The pipes are sockets, which have ref and unref; the stream types do not declare them.
    type Handle = { ref?: () => void; unref?: () => void };
    for (const handle of [child, child.stdin, child.stdout, child.stderr] as Handle[]) {
      if (active) handle.ref?.();
      else handle.unref?.();
    }
  }

  private idle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop(), this.options.idleMs ?? 10 * 60_000).unref();
  }

  private unavailable() {
    this.unavailableUntil = Date.now() + (this.options.retryAfterMs ?? 10 * 60_000);
  }

  private stop() {
    clearTimeout(this.idleTimer);
    const child = this.child;
    this.child = undefined;
    if (!child) return;
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
}
