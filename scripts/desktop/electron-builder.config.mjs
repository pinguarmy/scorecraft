import path from 'node:path';

export function desktopConfig({ root, appDir, stage, scratch, electronVersion }) {
  const nativeWindows = process.platform === 'win32';
  const macIdentity = process.env.CSC_NAME || (process.env.CSC_LINK ? undefined : '-');
  return {
    appId: 'com.pinguarmy.scorecraft',
    productName: 'ScoreCraft',
    electronVersion,
    directories: { app: appDir, output: path.join(root, 'desktop-release') },
    files: ['main.mjs', 'package.json'],
    asar: true,
    npmRebuild: false,
    artifactName: 'ScoreCraft-${version}-${os}-${arch}.${ext}',
    extraResources: [
      { from: path.join(scratch, 'dist'), to: 'scorecraft/dist' },
      { from: path.join(root, 'LICENSE'), to: 'scorecraft/LICENSE' },
      { from: path.join(root, 'THIRD_PARTY_NOTICES.md'), to: 'scorecraft/THIRD_PARTY_NOTICES.md' },
      { from: path.join(scratch, 'source.zip'), to: 'scorecraft/.data/source.zip' },
      { from: path.join(stage, 'omr'), to: 'omr' },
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
      maintainer: 'ScoreCraft contributors',
    },
  };
}
