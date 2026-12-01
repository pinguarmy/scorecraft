import path from 'node:path';

export function desktopConfig({ root, stage, scratch, electronVersion, afterPack }) {
  const nativeWindows = process.platform === 'win32';
  const macIdentity = process.env.CSC_NAME || (process.env.CSC_LINK ? undefined : '-');
  return {
    appId: 'com.pinguarmy.scorecraft',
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
      identity: macIdentity,
      hardenedRuntime: macIdentity !== '-',
      notarize: macIdentity !== '-',
    },
    dmg: { sign: false },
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
