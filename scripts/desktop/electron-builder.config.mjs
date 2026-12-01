import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const appId = 'com.pinguarmy.scorecraft';
const developerId = 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';

function notaryCredentials() {
  const env = process.env;
  if (env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID) {
    return { appleId: env.APPLE_ID, appleIdPassword: env.APPLE_APP_SPECIFIC_PASSWORD, teamId: env.APPLE_TEAM_ID };
  }
  if (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) {
    return {
      appleApiKey: env.APPLE_API_KEY,
      appleApiKeyId: env.APPLE_API_KEY_ID,
      appleApiIssuer: env.APPLE_API_ISSUER,
    };
  }
  if (env.APPLE_KEYCHAIN_PROFILE) return { keychainProfile: env.APPLE_KEYCHAIN_PROFILE, keychain: env.APPLE_KEYCHAIN };
  throw new Error('A release requires Apple notarization credentials (for example APPLE_KEYCHAIN_PROFILE)');
}

export function macReleaseMode() {
  const mode = process.env.SCORECRAFT_MAC_SIGNING ?? 'development';
  if (mode === 'development') return false;
  if (mode !== 'release') throw new Error('SCORECRAFT_MAC_SIGNING must be development or release');
  if (process.env.CSC_NAME === '-') throw new Error('A release requires a Developer ID Application certificate');
  notaryCredentials();
  return true;
}

export async function verifyMacApp(app, { release }) {
  const requirement = `identifier "${appId}"` + (release ? ` and ${developerId}` : '');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', `-R=${requirement}`, app]);
  // Code under Resources is sealed as data. --deep alone doesn't validate these nested signatures.
  const java = path.join(app, 'Contents/Resources/omr/java');
  const tools = (await readdir(path.join(java, 'bin'))).map((name) => path.join(java, 'bin', name));
  const libraries = (await readdir(path.join(java, 'lib'), { recursive: true }))
    .filter((name) => name.endsWith('.dylib'))
    .map((name) => path.join(java, 'lib', name));
  await run('/usr/bin/codesign', ['--verify', '--strict', ...tools, ...libraries, path.join(java, 'lib/jspawnhelper')]);
  if (release) {
    await run('/usr/bin/xcrun', ['stapler', 'validate', app]);
    await run('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=2', app]);
  }
}

export async function verifyMacDmg(image) {
  await run('/usr/bin/codesign', ['--verify', '--strict', `-R=${developerId}`, image]);
  await run('/usr/bin/xcrun', ['stapler', 'validate', image]);
  await run('/usr/sbin/spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', image]);
}

export async function notarizeMacDmg(image) {
  const { notarize } = await import('@electron/notarize');
  await notarize({ appPath: path.resolve(image), ...notaryCredentials() });
  await verifyMacDmg(image);
}

export async function signDevelopmentApp(app) {
  // PRs never import certificates, discover a real identity, or submit a build to Apple.
  const { signAsync } = await import('@electron/osx-sign');
  await signAsync({
    app,
    platform: 'darwin',
    identity: '-',
    identityValidation: false,
    preEmbedProvisioningProfile: false,
    preAutoEntitlements: false,
    ignore: (file) => file.startsWith(path.join(app, 'Contents/Resources/')),
    optionsForFile: () => ({ hardenedRuntime: false, timestamp: 'none' }),
  });
}

export function desktopConfig({ root, stage, scratch, electronVersion, afterPack, macRelease = false }) {
  const nativeWindows = process.platform === 'win32';
  return {
    appId,
    productName: 'ScoreCraft',
    electronVersion,
    directories: { output: path.join(root, 'desktop-release') },
    files: ['main.mjs', 'package.json'],
    asar: true,
    // The app source already includes every runtime dependency; don't collect npm modules.
    beforeBuild: () => false,
    afterPack,
    artifactName: 'ScoreCraft-${version}-${os}-${arch}.${ext}',
    extraResources: [
      { from: path.join(scratch, 'dist'), to: 'scorecraft/dist' },
      { from: path.join(root, 'LICENSE'), to: 'scorecraft/LICENSE' },
      { from: path.join(root, 'THIRD_PARTY_NOTICES.md'), to: 'scorecraft/THIRD_PARTY_NOTICES.md' },
      { from: path.join(scratch, 'source.zip'), to: 'scorecraft/.data/source.zip' },
      { from: path.join(stage, 'omr'), to: 'omr' },
      { from: path.join(scratch, 'licenses'), to: 'licenses' },
    ],
    icon: path.join(root, 'desktop', 'assets', 'icon.png'),
    mac: {
      category: 'public.app-category.music',
      identity: macRelease ? process.env.CSC_NAME || undefined : null,
      type: 'distribution',
      forceCodeSigning: macRelease,
      hardenedRuntime: macRelease,
      notarize: macRelease,
      // These are data, including a separately vendor-signed Temurin runtime. Do not replace
      // its JIT entitlements or write signatures onto JARs, scores, audio or licenses.
      signIgnore: ['/ScoreCraft\\.app/Contents/Resources/'],
    },
    dmg: {
      sign: macRelease,
      // Releases staple the final DMG. A blockmap generated before stapling would be stale.
      writeUpdateInfo: false,
      artifactName: macRelease ? 'ScoreCraft-${version}-mac-${arch}.dmg' : 'ScoreCraft-${version}-mac-${arch}-dev.dmg',
    },
    win: {
      // electron-builder edits the PE icon and metadata on every host. Only sign on Windows.
      signExecutable: nativeWindows,
      // Do not re-sign vendor JDK tools. ScoreCraft.exe and the installer
      // have separate explicit signing paths in electron-builder.
      signExts: ['!.exe', '!.EXE'],
    },
    nsis: {
      artifactName: 'ScoreCraft-${version}-${os}-${arch}-setup.${ext}',
      oneClick: false,
      perMachine: false,
      differentialPackage: false,
    },
    linux: {
      category: 'AudioVideo',
      executableName: 'scorecraft',
    },
    deb: {
      packageCategory: 'sound',
      // Include the builder defaults plus Chromium graphics/audio and bundled Java's fonts.
      // apt resolves the renamed t64 packages on newer Debian/Ubuntu releases.
      depends: [
        'libgtk-3-0t64 | libgtk-3-0',
        'libnotify4',
        'libnss3',
        'libxss1',
        'libxtst6',
        'xdg-utils',
        'libatspi2.0-0t64 | libatspi2.0-0',
        'libuuid1',
        'libsecret-1-0',
        'libgbm1',
        'libasound2t64 | libasound2',
        'libfontconfig1',
        'libfreetype6',
        'fonts-dejavu-core',
      ],
      recommends: ['apparmor', 'libappindicator3-1'],
    },
  };
}
