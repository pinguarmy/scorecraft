import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../desktop/windows-launcher.c', import.meta.url));
const manifest = fileURLToPath(new URL('../../desktop/windows-launcher.manifest', import.meta.url));

function toolchain() {
  const programFiles = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const vswhere = path.join(programFiles, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const installation = execFileSync(
    vswhere,
    [
      '-latest',
      '-products',
      '*',
      '-requires',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
      '-property',
      'installationPath',
      '-utf8',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  ).trim();
  if (!path.isAbsolute(installation)) throw new Error('Install Visual Studio C++ x64 build tools and the Windows SDK.');
  const vcvars = path.join(installation, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
  const cmd = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
  // /d disables Command Processor AutoRun. The fixed command refers to the
  // setup file through an environment value, not interpolated shell source.
  const configured = execFileSync(cmd, ['/d', '/u', '/s', '/c', '""%SCORECRAFT_VCVARS%" >nul && set"'], {
    env: { ...process.env, SCORECRAFT_VCVARS: vcvars },
    encoding: 'utf16le',
    timeout: 60_000,
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
  const env = Object.fromEntries(
    configured.split(/\r?\n/).flatMap((line) => {
      const equals = line.indexOf('=');
      return equals < 1 ? [] : [[line.slice(0, equals).toUpperCase(), line.slice(equals + 1)]];
    }),
  );
  if (!env.VCTOOLSINSTALLDIR || !path.isAbsolute(env.VCTOOLSINSTALLDIR) || !env.INCLUDE || !env.LIB) {
    throw new Error('Visual Studio did not configure a native x64 compiler and Windows SDK.');
  }
  // Ignore environment options that could override the checked build command.
  for (const key of ['CL', '_CL_', 'LINK', '_LINK_']) delete env[key];
  const cl = path.join(env.VCTOOLSINSTALLDIR, 'bin', 'Hostx64', 'x64', 'cl.exe');
  return { cl, env };
}

/** Build a separate launcher without editing the staged vendor JDK. */
export async function buildWindowsLauncher(omr) {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('Building the Windows launcher requires native Windows x64 and Visual Studio C++ build tools.');
  }
  const root = await realpath(omr);
  const include = path.join(root, 'java', 'include');
  const { cl, env } = toolchain();
  const scratch = await realpath(await mkdtemp(path.join(root, '.launcher-build-')));
  const filename = 'scorecraft-omr.exe';
  try {
    // Use explicit SDK and JNI includes; /MT keeps the launcher independent of
    // external CRT installation. The bundled JDK carries its own runtime DLLs.
    execFileSync(
      cl,
      [
        '/nologo',
        '/W4',
        '/O2',
        '/MT',
        '/D_UNICODE',
        '/DUNICODE',
        '/utf-8',
        `/I${include}`,
        `/I${path.join(include, 'win32')}`,
        `/Fe${filename}`,
        source,
        '/link',
        '/SUBSYSTEM:CONSOLE',
        '/MACHINE:X64',
        '/MANIFEST:EMBED',
        `/MANIFESTINPUT:${manifest}`,
      ],
      { cwd: scratch, env, timeout: 90_000, stdio: 'inherit', windowsHide: true },
    );
    const destination = path.join(root, 'bin');
    await mkdir(destination);
    await copyFile(path.join(scratch, filename), path.join(destination, filename));
  } finally {
    // Only remove the absolute, canonical scratch dir created by mkdtemp above.
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
