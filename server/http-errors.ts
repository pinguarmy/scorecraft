import { localizeMessage, reply, responseLocale, message } from './messages.js';
import type { ErrorRequestHandler } from 'express';
import multer from 'multer';

/**
 * An error whose HTTP status is decided where it is thrown. The error handler sends `status` and the
 * (sanitised) message, so the status never has to be inferred from the wording of the message.
 */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Error text that is safe to show to the client: no control characters, bounded length. */
export function safeMessage(error: unknown): string {
  const value = error instanceof Error ? error.message : message('recognitionFailed');
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 3000);
}

export function createErrorHandler(options: { maxUploadBytes: number }): ErrorRequestHandler {
  return (error, _req, res, _next) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ message: reply(res, 'uploadLimit', Math.round(options.maxUploadBytes / 1024 / 1024)) });
      } else {
        // Every upload accepts exactly one file part, and no other fields.
        res.status(400).json({ message: reply(res, 'selectFile') });
      }
      return;
    }
    const status = error instanceof HttpError ? error.status : 500;
    res.status(status).json({ message: localizeMessage(safeMessage(error), responseLocale(res)) });
  };
}
