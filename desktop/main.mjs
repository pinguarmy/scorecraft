import { app, BrowserWindow, dialog, Menu, protocol, session } from 'electron';
import { randomBytes } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { createAudiverisEngine } from '../server/engine.js';
import { prepareDataRoot } from '../server/job-files.js';
import { message } from '../server/messages.js';
import { bundledEngineOptions } from './engine-launch.mjs';
import { nativeMessage } from './native-locale.mjs';
import { APP_ORIGIN, SCHEME, createProtocolHandler, isAppBlobURL, isAppURL } from './runtime-protocol.mjs';

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const engineAbort = new AbortController();
let window;
let browserSession;
let shuttingDown = false;
let shutdownComplete = false;
let startup;
let runtime;

function showNativeError(key) {
  dialog.showErrorBox('ScoreCraft', nativeMessage(key, app.isReady() ? app.getLocale() : undefined));
}

function configureUserData() {
  const override = process.env.SCORECRAFT_DESKTOP_USER_DATA;
  if (override !== undefined && !path.isAbsolute(override)) {
    throw new Error('SCORECRAFT_DESKTOP_USER_DATA must be an absolute path.');
  }
  const userData = path.resolve(override ?? app.getPath('userData'));
  mkdirSync(userData, { recursive: true, mode: 0o700 });
  // Treat the app-owned canonical directory as the root. Never follow symlinks in its writable state subtree.
  const canonical = realpathSync(userData);
  app.setPath('userData', canonical);
  app.setPath('sessionData', canonical);
  return canonical;
}

function desktopEngine(userData) {
  try {
    return createAudiverisEngine({
      root: userData,
      ...bundledEngineOptions(process.resourcesPath, userData),
      signal: engineAbort.signal,
      ...(process.env.SCORECRAFT_DESKTOP_ENGINE_DIAGNOSTICS === '1'
        ? { onProbeFailure: (diagnostic) => console.error('[desktop engine probe]', JSON.stringify(diagnostic)) }
        : {}),
    });
  } catch {
    console.error('[desktop engine probe] bundled engine layout unavailable');
    const detail = message('desktopIncomplete');
    return {
      health: async () => ({ available: false, name: 'Audiveris', detail }),
      recognize: async () => {
        throw new Error(detail);
      },
    };
  }
}

async function start(userData) {
  if (shuttingDown) return;
  const { data: storageRoot } = await prepareDataRoot(userData, path.join(userData, 'state'));
  const token = randomBytes(32).toString('hex');
  const serverApp = await createApp({
    root: path.join(process.resourcesPath, 'scorecraft'),
    storageRoot,
    dataDir: path.join(storageRoot, 'jobs'),
    libraryDir: path.join(storageRoot, 'library'),
    desktopProxyToken: token,
    engine: desktopEngine(userData),
  });
  if (shuttingDown) return;
  const server = serverApp.app.listen(0, '127.0.0.1');
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  runtime = { server, serverApp };
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  if (shuttingDown) return;

  const { port } = server.address();
  browserSession = session.defaultSession;
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.setDevicePermissionHandler(() => false);
  browserSession.protocol.handle(SCHEME, createProtocolHandler({ port, token }));
  browserSession.on('will-download', (event, item, contents) => {
    const url = item.getURL();
    if (contents !== window?.webContents || (!isAppURL(url) && !isAppBlobURL(url))) event.preventDefault();
  });

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : [{ role: 'fileMenu' }]),
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]),
  );
  showWindow();
}

function showWindow() {
  if (shuttingDown || !browserSession) return;
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return;
  }
  const win = new BrowserWindow({
    width: 1440,
    height: 960,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      plugins: true,
    },
  });
  window = win;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  const guardNavigation = (event) => {
    if (event.isMainFrame || (!isAppURL(event.url) && !isAppBlobURL(event.url))) event.preventDefault();
  };
  win.webContents.on('will-frame-navigate', guardNavigation);
  win.webContents.on('will-redirect', guardNavigation);
  // Windows may skip before-quit during system shutdown. Cancel the JVM as soon as notified.
  if (process.platform === 'win32') {
    win.on('session-end', () => {
      runtime?.serverApp.close();
      engineAbort.abort();
      browserSession.flushStorageData();
    });
  }
  win.on('closed', () => {
    window = undefined;
  });
  win.once('ready-to-show', () => {
    if (!shuttingDown) win.show();
  });
  void win.loadURL(`${APP_ORIGIN}/`).catch((error) => {
    if (shuttingDown || win.isDestroyed()) return;
    console.error('Could not load ScoreCraft:', error);
    showNativeError('openWorkspace');
    app.quit();
  });
}

function onQuit(event) {
  if (shutdownComplete) return;
  event.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;
  runtime?.serverApp.close();
  engineAbort.abort();
  void (async () => {
    await startup;
    if (runtime) {
      const { server, serverApp } = runtime;
      // Close admission first, then let accepted writes and the cancelled job finish saving.
      await Promise.all([new Promise((resolve) => server.close(resolve)), serverApp.workerStopped()]);
    }
    browserSession?.flushStorageData();
  })()
    .catch(console.error)
    .finally(() => {
      shutdownComplete = true;
      app.quit();
    });
}

try {
  const userData = configureUserData();
  if (!app.requestSingleInstanceLock()) {
    app.quit();
  } else {
    app.on('second-instance', showWindow);
    app.on('activate', showWindow);
    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });
    app.on('before-quit', onQuit);
    process.once('SIGINT', () => app.quit());
    process.once('SIGTERM', () => app.quit());
    startup = app
      .whenReady()
      .then(() => start(userData))
      .catch((error) => {
        console.error('Could not start ScoreCraft:', error);
        if (!shuttingDown) {
          showNativeError('startWorkspace');
          app.quit();
        }
      });
  }
} catch (error) {
  console.error('Could not configure ScoreCraft:', error);
  showNativeError('openData');
  app.exit(1);
}
