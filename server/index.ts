import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createApp } from './app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 4381);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be an integer between 1 and 65535.');
// SCORECRAFT_DATA_DIR moves the saved scores and scan jobs to another folder inside the project,
// e.g. `.data/e2e` for the browser tests, so they do not write into the everyday library.
const dataBase = process.env.SCORECRAFT_DATA_DIR?.trim();
const dataDirs = dataBase
  ? { dataDir: path.resolve(root, dataBase, 'jobs'), libraryDir: path.resolve(root, dataBase, 'library') }
  : {};
if (dataBase) console.log(`Data directory: ${path.resolve(root, dataBase)}`);
const { app, engine, close } = await createApp({ root, ...dataDirs });
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`ScoreCraft local service: http://127.0.0.1:${port}`);
  void engine
    .health()
    .then((health) =>
      console.log(
        `Audiveris: ${health.available ? 'available' : 'unavailable'} ${health.version ?? ''} ${health.detail ?? ''}`,
      ),
    );
});
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.on('error', (error) => {
  console.error(`Startup failed: ${error.message}`);
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    close();
    server.close(() => {
      process.exitCode = 0;
    });
    // Recognition subprocess is killed with its own bounded timeout. Immediate exit
    // would orphan a JVM, so let the active recognition finish before process exits.
    server.closeIdleConnections();
  });
}
