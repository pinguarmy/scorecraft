import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Only paths are supplied by the platform packager. No commands or flags are read from the manifest. */
export function readBundledEngine(omrRoot, targetPlatform = process.platform) {
  const manifest = JSON.parse(readFileSync(path.join(omrRoot, 'engine.json'), 'utf8'));
  function file(relative) {
    if (
      typeof relative !== 'string' ||
      relative.includes('\\') ||
      relative.includes(':') ||
      relative.split('/').some((part) => !part || part === '..' || part === '.')
    ) {
      throw new Error('The recognition engine manifest contains an invalid path.');
    }
    const filename = path.join(omrRoot, ...relative.split('/'));
    const st = statSync(filename);
    if (!st.isFile() || !st.size) throw new Error(`Missing recognition engine file: ${relative}`);
    return filename;
  }
  const windows = targetPlatform === 'win32';
  const java = file(manifest.java);
  if (
    (windows ? manifest.java !== 'java/bin/java.exe' : path.basename(java) !== 'java') ||
    (windows && manifest.launcher !== 'bin/scorecraft-omr.exe') ||
    !Array.isArray(manifest.classpath) ||
    !manifest.classpath.length ||
    !manifest.classpath.every((entry) => typeof entry === 'string' && entry.endsWith('.jar'))
  ) {
    throw new Error('The bundled recognition engine is incomplete or does not match this platform.');
  }
  const classpath = manifest.classpath.map(file);
  const tessdata = path.dirname(file('tessdata/eng.traineddata'));
  const bin = windows ? file(manifest.launcher) : java;
  return { bin, java, classpath, tessdata };
}

/** Launch the shipped JVM in-process on Windows via its native UTF-8 launcher. Never search PATH. */
export function bundledEngineOptions(resourcesPath, userData) {
  const omrRoot = path.join(resourcesPath, 'omr');
  const windows = process.platform === 'win32';
  const { bin, classpath, tessdata } = readBundledEngine(omrRoot);
  const home = path.join(userData, 'recognizer');
  const config = path.join(home, 'config');
  const cache = path.join(home, 'cache');
  const data = path.join(home, 'data');
  const temp = path.join(home, 'tmp');
  for (const dir of [config, cache, data, temp]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Do not inherit JAVA_TOOL_OPTIONS, external class paths or DLL/dylib search overrides.
  // Audiveris uses APPDATA on Windows and HOME or the XDG directories on Unix.
  const env = {
    HOME: home,
    USERPROFILE: home,
    APPDATA: config,
    LOCALAPPDATA: cache,
    XDG_DATA_HOME: data,
    XDG_CACHE_HOME: cache,
    XDG_CONFIG_HOME: config,
    TMP: temp,
    TEMP: temp,
    TMPDIR: temp,
    // The Windows Tesseract DLL uses narrow fopen; keep the model path ASCII relative to its cwd.
    TESSDATA_PREFIX: windows ? 'tessdata' : tessdata,
  };
  for (const key of [
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'SystemRoot',
    'WINDIR',
    'SystemDrive',
    'NUMBER_OF_PROCESSORS',
    'PROCESSOR_ARCHITECTURE',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.PATH = windows ? path.join(env.SystemRoot || 'C:\\Windows', 'System32') : '/usr/bin:/bin';
  const argsPrefix = [
    '-Djpackage.app-version=5.11.0',
    '--add-exports=java.desktop/sun.awt.image=ALL-UNNAMED',
    '--enable-native-access=ALL-UNNAMED',
    '-Dsun.java2d.uiScale.enabled=true',
    // Headless Linux has no GTK display scale to discover during Audiveris startup.
    ...(process.platform === 'linux' ? ['-Dsun.java2d.uiScale=1'] : []),
    '-Dfile.encoding=UTF-8',
    '-Djava.awt.headless=true',
    `-Duser.home=${home}`,
    `-Djava.io.tmpdir=${temp}`,
    `-Dorg.bytedeco.javacpp.cachedir=${path.join(cache, 'javacpp')}`,
    `-Daudiveris.data=${data}`,
    `-Daudiveris.config=${config}`,
    `-Daudiveris.cache=${cache}`,
    '-Xms256m',
    '-Xmx2g',
    '-cp',
    classpath.join(path.delimiter),
    'Audiveris',
  ];
  return { bin, argsPrefix, env, ...(windows ? { root: omrRoot } : {}) };
}
